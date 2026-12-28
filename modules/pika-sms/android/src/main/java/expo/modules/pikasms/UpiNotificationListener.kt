package expo.modules.pikasms

import android.app.Notification
import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray

/**
 * Money received through Google Pay or PhonePe often has no bank SMS (incoming UPI on
 * Federal Bank sends none), but the UPI app always posts a notification. With
 * notification access granted, this reads only those two apps' notifications and
 * forwards only "money received" ones; everything else stays on the phone.
 *
 * They go through the same queue and upload as SMS, with sender GPAY / PHONEPE and the
 * body "title\ntext"; the server parses them.
 */
class UpiNotificationListener : NotificationListenerService() {

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    if (isMessagesApp(applicationContext, sbn.packageName)) {
      scheduleInboxScan(applicationContext)
      SmsDigest.catchUp(applicationContext)
      return
    }
    runCatching { handle(applicationContext, sbn) }
  }

  /** (Re)bound after a reboot or process death: pick up SMS, credits and a digest missed meanwhile. */
  override fun onListenerConnected() {
    val app = applicationContext
    scheduleInboxScan(app)
    // A force-stop cancelled the 21:00 worker; this is the part Android brings back.
    SmsDigest.catchUp(app)
    val store = SmsStore(app)
    if (!store.enabled || !store.upiAppsEnabled) return
    val active = runCatching { activeNotifications }.getOrNull() ?: return
    val cutoff = System.currentTimeMillis() - CATCH_UP_WINDOW_MS
    active.filter { it.postTime >= cutoff }.forEach { sbn -> runCatching { handle(app, sbn) } }
  }

  companion object {
    /** Package name → sender the server knows. */
    val PACKAGES = mapOf(
      "com.google.android.apps.nbu.paisa.user" to "GPAY",
      "com.phonepe.app" to "PHONEPE",
    )

    // Mirrored by tests/upi-listener-filter.test.mjs; keep both in step. No `$` here (Kotlin templates).
    private const val AMOUNT_PATTERN = """(\u20B9|\brs\.?|\binr)\s*[0-9][0-9,]*(\.[0-9]{1,2})?"""
    private const val RECEIVE_PATTERN = """\b(received|paid you|credited|got)\b"""

    private val AMOUNT = Regex(AMOUNT_PATTERN, RegexOption.IGNORE_CASE)
    private val RECEIVE = Regex(RECEIVE_PATTERN, RegexOption.IGNORE_CASE)

    private const val CATCH_UP_WINDOW_MS = 24L * 60 * 60 * 1000
    private const val SEEN_MAX = 200
    private const val UPLOAD_TIMEOUT_MS = 35_000
    private const val LOCK_WAIT_MS = 5_000L

    /** Messages apps that post a notification per incoming SMS, besides the default one. */
    private val MESSAGES_APPS = setOf(
      "com.google.android.apps.messaging",
      "com.android.mms",
      "com.samsung.android.messaging",
      "com.oneplus.mms",
      "com.coloros.mms",
      "com.android.messaging",
    )

    private const val SCAN_DELAY_MS = 2_000L
    private val main = Handler(Looper.getMainLooper())
    private val scanTask = Runnable { scanAndUpload() }
    private var appContext: Context? = null

    private fun isMessagesApp(context: Context, pkg: String): Boolean =
      pkg in MESSAGES_APPS || pkg == runCatching { Telephony.Sms.getDefaultSmsPackage(context) }.getOrNull()

    /**
     * A messages-app notification means an SMS just arrived. Its text is never read:
     * it only triggers the inbox catch-up, which keeps bank senders only. This works
     * on phones that stop the SMS receiver after a swipe from recents, because Android
     * keeps a notification listener bound. Debounced: the SMS may land in the inbox a
     * moment after its notification, and a burst needs one scan.
     */
    fun scheduleInboxScan(context: Context) {
      if (!SmsStore(context).enabled) return
      appContext = context.applicationContext
      main.removeCallbacks(scanTask)
      main.postDelayed(scanTask, SCAN_DELAY_MS)
    }

    private fun scanAndUpload() {
      val context = appContext ?: return
      Thread { catchUpNow(context, UPLOAD_TIMEOUT_MS, LOCK_WAIT_MS) }.start()
    }

    /**
     * The inbox catch-up: queues bank SMS that reached the inbox since the last scan and
     * uploads them; what doesn't go now is left to SmsUploadWorker. Blocking, so call it
     * off the main thread. `uploadQueued`: upload SMS already waiting in the queue even
     * when the scan finds nothing new (the server's wake-up push, PikaPush). Returns how
     * many were newly queued.
     */
    fun catchUpNow(context: Context, readTimeoutMs: Int, waitMs: Long, uploadQueued: Boolean = false): Int {
      val store = SmsStore(context)
      if (!store.enabled) return 0
      val added = runCatching { InboxScanner.scan(context) }.getOrDefault(0)
      if (added > 0) store.lastReceivedAt = System.currentTimeMillis()
      else if (!uploadQueued || store.queue().isEmpty()) return 0
      val outcome = runCatching { SmsUploader.upload(context, readTimeoutMs = readTimeoutMs, waitMs = waitMs) }
        .getOrDefault(SmsUploader.Outcome.RETRY)
      if (outcome == SmsUploader.Outcome.RETRY) SmsUploadWorker.schedule(context)
      return added
    }

    /** `when` unless it's unset or implausible (more than a minute after, or a week before, posting). */
    fun stableTime(whenMs: Long, postTime: Long): Long =
      if (whenMs > 0 && whenMs <= postTime + 60_000 && whenMs >= postTime - 7L * 24 * 60 * 60 * 1000) whenMs else postTime

    /** Only a rupee amount plus a receive word leaves the phone. */
    fun isIncomingMoney(text: String): Boolean = AMOUNT.containsMatchIn(text) && RECEIVE.containsMatchIn(text)

    private fun handle(context: Context, sbn: StatusBarNotification) {
      val sender = PACKAGES[sbn.packageName] ?: return
      val store = SmsStore(context)
      if (!store.enabled || !store.upiAppsEnabled) return

      val n = sbn.notification ?: return
      // A group summary repeats its children ("2 new payments"); the children carry the details.
      if ((n.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
      val extras = n.extras ?: return
      val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
      val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
      val big = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
      val detail = if (big.length > text.length) big else text
      val body = listOf(title, detail).filter { it.isNotEmpty() }.joinToString("\n")
      if (body.isEmpty() || !isIncomingMoney(body)) return

      // The payment's time: the notification's `when`, which a re-post (update) of it
      // keeps, unlike postTime. The server tells two payments with the same words
      // ("Rony paid you ₹5,000" every month) apart by it, so it must be stable.
      val at = stableTime(n.`when`, sbn.postTime)

      // The app re-posts (updates) the same notification; forward each one once, ever,
      // not just while it sits in the queue, or the server would see a new payment.
      val seenKey = "$sender|${sbn.key}|${body.hashCode()}|$at"
      if (!Seen(context).add(seenKey)) return

      store.enqueue(listOf(QueuedSms(QueuedSms.keyFor(sender, body, at), sender, body, at)))
      store.lastUpiAt = System.currentTimeMillis()

      // The listener is a bound service, so the process stays up for the upload.
      Thread {
        val outcome = runCatching { SmsUploader.upload(context, readTimeoutMs = UPLOAD_TIMEOUT_MS, waitMs = LOCK_WAIT_MS) }
          .getOrDefault(SmsUploader.Outcome.RETRY)
        if (outcome == SmsUploader.Outcome.RETRY) SmsUploadWorker.schedule(context)
      }.start()
    }
  }

  /** Bounded record of forwarded notifications, newest last. */
  private class Seen(context: Context) {
    private val prefs: SharedPreferences =
      context.applicationContext.getSharedPreferences("pika_upi_seen", Context.MODE_PRIVATE)

    /** False when `key` was already forwarded. */
    fun add(key: String): Boolean {
      synchronized(LOCK) {
        val arr = JSONArray(prefs.getString("keys", "[]"))
        val keys = (0 until arr.length()).map { arr.getString(it) }
        if (key in keys) return false
        val kept = (keys + key).takeLast(SEEN_MAX)
        prefs.edit().putString("keys", JSONArray(kept).toString()).apply()
        return true
      }
    }

    companion object {
      private val LOCK = Any()
    }
  }
}
