package expo.modules.pikasms

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Receives the server's FCM pushes. expo-notifications declares its own
 * FirebaseMessagingService at intent-filter priority -1 so an app's can take over; ours
 * has the default (0), so Firebase hands MESSAGING_EVENT to this one. Pika doesn't use
 * Expo push, so nothing is lost.
 */
class PikaMessagingService : FirebaseMessagingService() {
  override fun onNewToken(token: String) {
    val store = SmsStore(applicationContext)
    // Registered before: move the registration to the new token. Not registered (signed
    // out, or the app never ran): the app registers on its next start.
    val current = store.pushToken
    if (!current.isNullOrBlank() && current != token) PushRegisterWorker.enqueue(applicationContext, token)
  }

  override fun onMessageReceived(message: RemoteMessage) {
    // Runs on Firebase's background thread with a few seconds to finish; a bad push
    // must never crash the process.
    runCatching { PikaPush.handle(applicationContext, message.data) }
  }
}

/**
 * Draws a server push. Data-only messages (the contract in pika-v2 .scratch/push-plan.md):
 * `kind` digest | bills | balance | weekly | transaction | announcement | sms_sync, `title`,
 * `body`, `tag` (a newer push with the same tag replaces the older), `url` (in-app path
 * opened on tap), `logId` (the server's push-log row: a tap reports it as opened),
 * optional `image` (signed PNG URL), `card` (transaction: the SMS card summary JSON),
 * `pending` / `total` (digest).
 *
 * `sms_sync` is silent: the server saw no bank SMS from this phone for a day (a battery
 * manager may have stopped Pika), so it runs the inbox catch-up and shows nothing.
 */
@SuppressLint("MissingPermission")
object PikaPush {
  /** In-app paths only: "/", "/sms", "/transactions/abc?x=1". No scheme, no "//host". */
  const val PATH_PATTERN = """^/(?!/)[A-Za-z0-9_\-./?=&%+~:]*$"""
  private val PATH = Regex(PATH_PATTERN)

  /**
   * Query parameter on a push's tap target carrying its push-log id; the app strips it
   * and reports the open (src/app/+native-intent.tsx). Mirrored by OPEN_PARAM in
   * src/lib/push-decide.ts.
   */
  const val OPEN_PARAM = "pikaPush"
  private val LOG_ID = Regex("^[0-9A-Fa-f-]{36}$")

  // The wake-up's upload must fit in onMessageReceived's time; what doesn't goes to SmsUploadWorker.
  private const val SYNC_READ_TIMEOUT_MS = 6_000
  private const val SYNC_LOCK_WAIT_MS = 1_000L
  private const val OPENED_TIMEOUT_MS = 5_000

  // Firebase gives onMessageReceived about 20 s; the picture and the live digest fit well inside.
  private const val IMAGE_BUDGET_MS = 8_000L
  private const val DIGEST_TIMEOUT_MS = 8_000
  // Short side of the server's 1024×512 picture: decoded as is, never upscaled.
  private const val PICTURE_SHORT_SIDE = 512
  private const val ACCENT = 0xFF4D8EFF.toInt()

  private class Channel(val id: String, val name: String, val description: String, val importance: Int)

  private val BILLS = Channel("pika_push_bills", "Bills due", "Charges and reminders due tomorrow", NotificationManager.IMPORTANCE_HIGH)
  private val BALANCE = Channel("pika_push_balance", "Balance checks", "When an account in Pika stops matching the bank", NotificationManager.IMPORTANCE_HIGH)
  private val WEEKLY = Channel("pika_push_weekly", "Weekly summary", "Sunday evening summary of the week's spending", NotificationManager.IMPORTANCE_DEFAULT)
  private val ACTIVITY = Channel("pika_push_activity", "Transactions added elsewhere", "Transactions added on the web, through MCP or Telegram", NotificationManager.IMPORTANCE_DEFAULT)
  private val ANNOUNCEMENTS = Channel("pika_push_announcements", "Announcements", "News and messages from Pika", NotificationManager.IMPORTANCE_DEFAULT)

  fun handle(context: Context, data: Map<String, String>) {
    val store = SmsStore(context)
    // Not registered on this phone (signed out; the server's DELETE may not have got through).
    if (store.pushToken.isNullOrBlank()) return
    store.lastPushAt = System.currentTimeMillis()

    val kind = data["kind"]?.trim()
    if (kind == "sms_sync") {
      syncInbox(context, store)
      return
    }
    val title = data["title"]?.trim().orEmpty()
    val body = data["body"]?.trim().orEmpty()
    val tag = data["tag"]?.trim()?.takeIf { it.isNotEmpty() } ?: kind ?: "push"
    val logId = data["logId"]?.trim()?.takeIf { LOG_ID.matches(it) }
    val uri = withOpenTag(uriFor(data["url"]), logId)
    val image = data["image"]?.trim()?.takeIf { it.isNotEmpty() }

    when (kind) {
      "digest" -> digest(context, store, data, uri, logId)
      "transaction" -> transaction(context, tag, data, uri, title, body)
      "bills" -> simple(context, BILLS, idFor(tag), title, body, uri, image, NotificationCompat.CATEGORY_REMINDER)
      "balance" -> simple(context, BALANCE, balanceId(tag), title, body, uri, image, NotificationCompat.CATEGORY_STATUS)
      "weekly" -> simple(context, WEEKLY, idFor(tag), title, body, uri, image, NotificationCompat.CATEGORY_STATUS)
      // Admin campaigns (tag "campaign-<id>"): always on, no setting; Android's channel switch can mute them.
      "announcement" -> simple(context, ANNOUNCEMENTS, idFor(tag), title, body, uri, image, NotificationCompat.CATEGORY_MESSAGE)
      // A kind this build doesn't know yet: still show what the server wrote.
      else -> if (title.isNotEmpty()) simple(context, ACTIVITY, idFor(tag), title, body, uri, image, null)
    }
  }

  /** "/transactions/abc" → "pika://transactions/abc", the form expo-router and the SMS cards use. */
  fun uriFor(path: String?): String {
    val p = path?.trim()
    if (p.isNullOrEmpty() || !PATH.matches(p)) return "pika://"
    return "pika://" + p.removePrefix("/")
  }

  /** "pika://sms" + id → "pika://sms?pikaPush=<id>" (no id: unchanged). */
  fun withOpenTag(uri: String, logId: String?): String {
    if (logId.isNullOrEmpty()) return uri
    return uri + (if (uri.contains('?')) "&" else "?") + OPEN_PARAM + "=" + logId
  }

  /**
   * The server's wake-up: the same inbox catch-up a messages-app notification starts
   * (UpiNotificationListener), run here on Firebase's thread, plus whatever was already
   * queued. No notification. The time is kept for Settings → Bank SMS.
   */
  private fun syncInbox(context: Context, store: SmsStore) {
    store.lastServerWakeAt = System.currentTimeMillis()
    UpiNotificationListener.catchUpNow(context, SYNC_READ_TIMEOUT_MS, SYNC_LOCK_WAIT_MS, uploadQueued = true)
  }

  private fun idFor(tag: String) = "push:$tag".hashCode()

  /** "balance-<accountId>" shares the id of the phone's own alert for that account, so one replaces the other. */
  private fun balanceId(tag: String): Int =
    if (tag.startsWith("balance-") && tag.length > 8) "balance:${tag.removePrefix("balance-")}".hashCode() else idFor(tag)

  /**
   * The 9 pm digest. The push's `digest` (the GET /api/sms/digest body) has the lines and
   * the "Add all" count; a push without it gets the list from the server, and failing
   * that, the push's own counts. Marks tonight's digest as done, so the phone's own digest
   * doesn't repeat it; when a digest notification was already posted today, this one
   * updates it without a second sound. (lastDigestDay alone can't tell: the phone's digest
   * also sets it when it posted nothing.)
   */
  private fun digest(context: Context, store: SmsStore, data: Map<String, String>, uri: String, logId: String?) {
    val today = SmsDigest.today()
    val alreadyShown = store.digestPostedDay == today
    store.lastDigestDay = today

    val apiUrl = store.apiUrl
    val token = store.token
    val pushed = data["digest"]?.let { runCatching { JSONObject(it) }.getOrNull() }?.takeIf { it.has("pending") }
    val live = pushed ?: if (!apiUrl.isNullOrBlank() && !token.isNullOrBlank()) {
      SmsDigest.fetch(apiUrl, token, DIGEST_TIMEOUT_MS).let { (code, json) -> if (code == 200) json else null }
    } else {
      null
    }
    val digest = live ?: JSONObject().apply {
      put("pending", data["pending"]?.trim()?.toIntOrNull() ?: 0)
      data["total"]?.let { put("total", it) }
      data["complete"]?.trim()?.toIntOrNull()?.let { put("complete", it) }
      data["currency"]?.let { put("currency", it) }
      data["items"]?.let { runCatching { JSONArray(it) }.getOrNull() }?.let { put("items", it) }
    }
    // Reviewed in the meantime: nothing to remind about.
    if (digest.optInt("pending") <= 0) {
      SmsNotifier.cancelDigest(context)
      return
    }
    SmsNotifier.notifyDigest(context, digest, silent = alreadyShown, uri = uri, logId = logId)
  }

  private fun transaction(context: Context, tag: String, data: Map<String, String>, uri: String, title: String, body: String) {
    val card = data["card"]?.let { runCatching { JSONObject(it) }.getOrNull() }
    if (card == null && title.isEmpty()) return
    ensureChannel(context, ACTIVITY)
    SmsNotifier.notifyPushedTransaction(
      context, idFor(tag), ACTIVITY.id, card, uri,
      title.ifEmpty { card?.let { SmsNotifier.headline(it) } ?: "Transaction added" }, body,
      SystemClock.elapsedRealtime() + SmsNotifier.ICON_BUDGET_MS,
    )
  }

  /** Title and text; with a picture, the picture fills the expanded notification. */
  private fun simple(
    context: Context,
    channel: Channel,
    id: Int,
    title: String,
    body: String,
    uri: String,
    image: String?,
    category: String?,
  ) {
    if (title.isEmpty() && body.isEmpty()) return
    if (!SmsNotifier.canNotify(context)) return
    ensureChannel(context, channel)
    val picture: Bitmap? = image?.let { IconCache.picture(it, PICTURE_SHORT_SIDE, SystemClock.elapsedRealtime() + IMAGE_BUDGET_MS) }
    val builder = NotificationCompat.Builder(context, channel.id)
      .setSmallIcon(SmsNotifier.smallIcon(context))
      .setColor(ACCENT)
      .setContentTitle(title.ifEmpty { "Pika" })
      .setContentText(body)
      .setContentIntent(SmsNotifier.openIntent(context, uri))
      .setAutoCancel(true)
      .setPriority(if (channel.importance >= NotificationManager.IMPORTANCE_HIGH) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
    if (category != null) builder.setCategory(category)
    if (picture != null) {
      builder
        .setLargeIcon(picture)
        .setStyle(
          NotificationCompat.BigPictureStyle()
            .bigPicture(picture)
            .bigLargeIcon(null as Bitmap?)
            .setBigContentTitle(title.ifEmpty { "Pika" })
            .setSummaryText(body),
        )
    } else if (body.isNotEmpty()) {
      builder.setStyle(NotificationCompat.BigTextStyle().bigText(body))
    }
    NotificationManagerCompat.from(context).notify(id, builder.build())
  }

  private fun ensureChannel(context: Context, channel: Channel) {
    if (Build.VERSION.SDK_INT < 26) return
    val nm = context.getSystemService(NotificationManager::class.java)
    if (nm.getNotificationChannel(channel.id) != null) return
    nm.createNotificationChannel(
      NotificationChannel(channel.id, channel.name, channel.importance).apply { description = channel.description },
    )
  }

  /**
   * POST /api/push/opened { logId }: a notification action was used without opening Pika
   * (the app reports taps that open it). Best effort, blocking: call it off the main thread.
   */
  fun reportOpened(context: Context, logId: String) {
    if (!LOG_ID.matches(logId)) return
    val store = SmsStore(context)
    val apiUrl = store.apiUrl
    val authToken = store.token
    if (store.pushToken.isNullOrBlank() || apiUrl.isNullOrBlank() || authToken.isNullOrBlank()) return
    runCatching {
      val conn = (URL(apiUrl.trimEnd('/') + "/api/push/opened").openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = OPENED_TIMEOUT_MS
        readTimeout = OPENED_TIMEOUT_MS
        doOutput = true
        setRequestProperty("Content-Type", "application/json")
        setRequestProperty("Authorization", "JWT $authToken")
        setRequestProperty("X-Pika-Client", "app")
      }
      try {
        conn.outputStream.use { it.write(JSONObject().put("logId", logId).toString().toByteArray()) }
        conn.responseCode
      } finally {
        conn.disconnect()
      }
    }
  }

  /**
   * POST /api/push/register { token, appVersion } with the session token. The HTTP
   * status, or -1 for a network error.
   */
  fun register(context: Context, apiUrl: String, authToken: String, pushToken: String): Int {
    val version = runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull()
    val payload = JSONObject().put("token", pushToken).apply { if (version != null) put("appVersion", version) }
    val conn = try {
      (URL(apiUrl.trimEnd('/') + "/api/push/register").openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = 15_000
        readTimeout = 30_000
        doOutput = true
        setRequestProperty("Content-Type", "application/json")
        setRequestProperty("Authorization", "JWT $authToken")
        setRequestProperty("X-Pika-Client", "app")
      }
    } catch (e: Exception) {
      return -1
    }
    return try {
      conn.outputStream.use { it.write(payload.toString().toByteArray()) }
      conn.responseCode
    } catch (e: Exception) {
      -1
    } finally {
      conn.disconnect()
    }
  }
}

/** Re-registers after Firebase rotates the token, with the app closed. */
class PushRegisterWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
    val ctx = applicationContext
    val pushToken = inputData.getString(KEY_TOKEN) ?: return@withContext Result.success()
    val store = SmsStore(ctx)
    val apiUrl = store.apiUrl
    val authToken = store.token
    // Signed out since: the app registers again after the next sign-in.
    if (store.pushToken.isNullOrBlank() || apiUrl.isNullOrBlank() || authToken.isNullOrBlank()) {
      return@withContext Result.success()
    }
    val code = PikaPush.register(ctx, apiUrl, authToken, pushToken)
    when {
      code in 200..299 -> {
        store.pushToken = pushToken
        store.pushRegisteredAt = System.currentTimeMillis()
        Result.success()
      }
      (code < 0 || code >= 500) && runAttemptCount < 5 -> Result.retry()
      // 401/403 (session gone) and the rest: the app registers on its next start.
      else -> Result.success()
    }
  }

  companion object {
    private const val KEY_TOKEN = "token"

    fun enqueue(context: Context, pushToken: String) {
      val request = OneTimeWorkRequestBuilder<PushRegisterWorker>()
        .setInputData(workDataOf(KEY_TOKEN to pushToken))
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
        .build()
      // The newest token wins.
      WorkManager.getInstance(context).enqueueUniqueWork("pika-push-register", ExistingWorkPolicy.REPLACE, request)
    }
  }
}
