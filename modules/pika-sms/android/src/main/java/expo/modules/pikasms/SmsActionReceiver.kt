package expo.modules.pikasms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import org.json.JSONObject

/**
 * Reply / Add / a pick chip / Undo tapped on an SMS notification, or Add all on the digest. Swaps the notification
 * to "Sending…" right away (otherwise the inline reply keeps spinning) and leaves the
 * network call to SmsActionWorker, which runs even if the app is closed.
 */
class SmsActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    // "Add all N" on the evening digest is about no one SMS.
    if (intent.action == ACTION_CONFIRM_ALL) {
      // On a server push's digest: using it counts as opening the push.
      intent.getStringExtra(EXTRA_LOG_ID)?.let { logId ->
        val done = goAsync()
        Thread {
          try {
            PikaPush.reportOpened(context, logId)
          } finally {
            done.finish()
          }
        }.start()
      }
      val complete = intent.getIntExtra(EXTRA_COMPLETE, 0)
      SmsNotifier.notifyDigestSending(context, if (complete > 0) "Adding $complete…" else "Adding…")
      SmsConfirmAllWorker.enqueue(context, intent.getIntExtra(EXTRA_PENDING, 0))
      return
    }
    val smsId = intent.getStringExtra(EXTRA_ID) ?: return
    val summary = intent.getStringExtra(EXTRA_SUMMARY) ?: "{}"
    val parsed = runCatching { JSONObject(summary) }.getOrNull()
    val title = parsed?.let { SmsNotifier.headline(it) } ?: "Bank SMS"

    when (intent.action) {
      ACTION_REPLY -> {
        val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(KEY_REPLY)?.toString()?.trim()
        if (text.isNullOrEmpty()) return
        SmsNotifier.notifySending(context, smsId, title)
        SmsActionWorker.enqueue(context, SmsActionWorker.Action.REPLY, smsId, summary, text)
      }
      ACTION_CONFIRM -> {
        SmsNotifier.notifySending(context, smsId, title)
        SmsActionWorker.enqueue(context, SmsActionWorker.Action.CONFIRM, smsId, summary, null)
      }
      ACTION_PICK -> {
        val pick = intent.getStringExtra(EXTRA_PICK)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return
        val label = pick.optString("label").takeIf { it.isNotBlank() }
          ?: pick.optJSONObject("category")?.optString("name").orEmpty()
        SmsNotifier.notifySending(context, smsId, title, if (label.isNotBlank()) "Adding as $label…" else "Sending…")
        SmsActionWorker.enqueue(context, SmsActionWorker.Action.PICK, smsId, summary, null, pick.toString())
      }
      ACTION_UNDO -> {
        SmsNotifier.notifySending(context, smsId, title, "Undoing…")
        SmsActionWorker.enqueue(context, SmsActionWorker.Action.UNDO, smsId, summary, null)
      }
    }
  }

  companion object {
    const val ACTION_REPLY = "expo.modules.pikasms.REPLY"
    const val ACTION_CONFIRM = "expo.modules.pikasms.CONFIRM"
    const val ACTION_PICK = "expo.modules.pikasms.PICK"
    const val ACTION_UNDO = "expo.modules.pikasms.UNDO"
    const val ACTION_CONFIRM_ALL = "expo.modules.pikasms.CONFIRM_ALL"
    const val EXTRA_ID = "smsId"
    const val EXTRA_SUMMARY = "summary"
    const val EXTRA_PICK = "pick"
    const val EXTRA_PENDING = "pending"
    const val EXTRA_COMPLETE = "complete"
    const val EXTRA_LOG_ID = "pushLogId"
    const val KEY_REPLY = "reply_text"
  }
}
