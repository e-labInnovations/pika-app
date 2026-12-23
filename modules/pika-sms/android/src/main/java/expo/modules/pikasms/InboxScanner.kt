package expo.modules.pikasms

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.core.content.ContextCompat

/**
 * Queues bank SMS from the inbox that arrived after the previous scan. Used when the
 * app opens and, from the notification listener, whenever the messages app posts a
 * notification — that path keeps working on phones that stop the SMS receiver once the
 * app is swiped away from recents.
 */
object InboxScanner {
  /** First scan ever: only the last few days, never the whole inbox. */
  private const val FIRST_SCAN_WINDOW_MS = 3L * 24 * 60 * 60 * 1000

  /**
   * An SMS's DATE is when the network stamped it, which can be before it lands in the
   * inbox; re-reading a little before the last scan catches those. Messages read twice
   * de-dupe in the queue, and the server answers `exists` for ones already sent.
   */
  private const val OVERLAP_MS = 15L * 60 * 1000

  private val lock = Any()

  /** Returns how many messages were newly queued. Does not upload. */
  fun scan(context: Context, sinceMs: Long? = null): Int = synchronized(lock) {
    val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
    if (!granted) return 0
    val store = SmsStore(context)
    val now = System.currentTimeMillis()
    val since = sinceMs
      ?: store.lastInboxScan.takeIf { it > 0 }?.let { it - OVERLAP_MS }
      ?: (now - FIRST_SCAN_WINDOW_MS)
    val found = mutableListOf<QueuedSms>()
    context.contentResolver.query(
      Telephony.Sms.Inbox.CONTENT_URI,
      arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
      "${Telephony.Sms.DATE} > ?",
      arrayOf(since.toString()),
      "${Telephony.Sms.DATE} ASC",
    )?.use { c ->
      while (c.moveToNext()) {
        val sender = c.getString(0) ?: continue
        if (!store.matchesSender(sender)) continue
        val body = c.getString(1) ?: continue
        val at = c.getLong(2)
        found.add(QueuedSms(QueuedSms.keyFor(sender, body, at), sender, body, at))
      }
    }
    store.lastInboxScan = now
    store.enqueue(found)
  }
}
