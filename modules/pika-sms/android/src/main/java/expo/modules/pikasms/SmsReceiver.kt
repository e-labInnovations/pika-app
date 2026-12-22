package expo.modules.pikasms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

/**
 * Receives every incoming SMS (even with the app closed), keeps the ones from bank
 * and wallet senders, queues them and uploads them straight away, so the suggestion
 * notification follows the SMS within seconds. goAsync() keeps the process alive for
 * the upload; whatever cannot be sent in that window goes to SmsUploadWorker.
 */
class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    val store = SmsStore(context)
    if (!store.enabled) return

    val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
    // A long SMS arrives as several parts from the same sender; join them.
    val items = parts.filterNotNull()
      .groupBy { it.originatingAddress ?: "" }
      .filterKeys { store.matchesSender(it) }
      .map { (sender, msgs) ->
        val body = msgs.joinToString("") { it.messageBody ?: "" }
        val at = msgs.minOf { it.timestampMillis }
        QueuedSms(QueuedSms.keyFor(sender, body, at), sender, body, at)
      }
    if (items.isEmpty()) return

    store.enqueue(items)
    store.lastReceivedAt = System.currentTimeMillis()

    val pending = goAsync()
    val app = context.applicationContext
    Thread {
      try {
        // A background broadcast may run ~60 s; stay well inside that.
        val outcome = runCatching { SmsUploader.upload(app, readTimeoutMs = UPLOAD_TIMEOUT_MS, waitMs = LOCK_WAIT_MS) }
          .getOrDefault(SmsUploader.Outcome.RETRY)
        if (outcome == SmsUploader.Outcome.RETRY) SmsUploadWorker.schedule(app)
      } finally {
        pending.finish()
      }
    }.start()
  }

  companion object {
    private const val UPLOAD_TIMEOUT_MS = 35_000
    private const val LOCK_WAIT_MS = 5_000L
  }
}
