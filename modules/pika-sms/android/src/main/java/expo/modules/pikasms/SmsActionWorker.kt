package expo.modules.pikasms

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Sends a notification reply (POST /api/sms/:id/reply), Add or a pick chip
 * (POST /api/sms/:id/confirm, a pick with its {category, title}) or Undo
 * (POST /api/sms/:id/undo) and replaces the notification with the outcome.
 */
class SmsActionWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

  enum class Action { REPLY, CONFIRM, PICK, UNDO }

  override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
    val ctx = applicationContext
    val smsId = inputData.getString(KEY_ID) ?: return@withContext Result.failure()
    val action = runCatching { Action.valueOf(inputData.getString(KEY_ACTION) ?: "") }.getOrNull()
      ?: return@withContext Result.failure()
    val original = runCatching { JSONObject(inputData.getString(KEY_SUMMARY) ?: "{}") }.getOrDefault(JSONObject())
    val pick = inputData.getString(KEY_PICK)?.let { runCatching { JSONObject(it) }.getOrNull() }
    val pickCategory = pick?.optJSONObject("category")?.takeIf { pickString(it, "id") != null }
    val pickTitle = pick?.let { pickString(it, "title") }
    val store = SmsStore(ctx)
    val apiUrl = store.apiUrl
    val token = store.token
    if (apiUrl.isNullOrBlank() || token.isNullOrBlank()) {
      SmsNotifier.notifySignedOut(ctx)
      return@withContext Result.success()
    }

    val (path, body) = when (action) {
      Action.REPLY -> "reply" to JSONObject().put("text", inputData.getString(KEY_TEXT) ?: "")
      Action.CONFIRM -> "confirm" to JSONObject()
      Action.PICK -> {
        if (pickCategory == null) {
          SmsNotifier.notifySuggestion(ctx, smsId, original, "Couldn't use that pick. Tap to review")
          return@withContext Result.success()
        }
        "confirm" to JSONObject().put("category", pickString(pickCategory, "id")).apply { if (pickTitle != null) put("title", pickTitle) }
      }
      Action.UNDO -> "undo" to JSONObject()
    }
    val conn = (URL("${apiUrl.trimEnd('/')}/api/sms/$smsId/$path").openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      connectTimeout = 15_000
      // The reply goes through the AI.
      readTimeout = 90_000
      doOutput = true
      setRequestProperty("Content-Type", "application/json")
      setRequestProperty("Authorization", "JWT $token")
      setRequestProperty("X-Pika-Client", "app")
    }
    try {
      conn.outputStream.use { it.write(body.toString().toByteArray()) }
      val code = conn.responseCode
      val text = (if (code in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() } ?: "{}"
      val json = runCatching { JSONObject(text) }.getOrDefault(JSONObject())
      val message = json.optJSONArray("errors")?.optJSONObject(0)?.optString("message")?.takeIf { it.isNotBlank() }
      when {
        code == 200 && action == Action.CONFIRM -> {
          SmsNotifier.notifyAdded(ctx, smsId, original, transactionId(json))
          Result.success()
        }
        code == 200 && action == Action.PICK -> {
          val picked = JSONObject(original.toString()).put("category", withBgColor(pickCategory, original.optJSONObject("category")))
          if (pickTitle != null) picked.put("title", pickTitle)
          SmsNotifier.notifyAdded(ctx, smsId, picked, transactionId(json))
          Result.success()
        }
        code == 200 && action == Action.UNDO -> {
          // Pending again with the same suggestion: show it with Add and the picks.
          SmsNotifier.notifySuggestion(ctx, smsId, JSONObject(original.toString()).put("complete", true), "Undone. Add it again, pick another or tap to edit")
          Result.success()
        }
        code == 200 -> {
          // New servers send the whole card as it now is (person, tags, split …); older
          // ones only amount, type, title and category name, merged over the old card.
          val summary = json.optJSONObject("card")?.takeIf { SmsNotifier.isRich(it) } ?: merge(original, json.optJSONObject("summary"))
          if (json.optString("status") == "added") {
            SmsNotifier.notifyAdded(ctx, smsId, summary, transactionId(json))
          } else {
            summary.put("complete", json.optBoolean("complete"))
            val hint = if (json.optBoolean("complete")) "Tap Add, or tap to edit" else "Needs a category. Tap to finish"
            // The rich card shows the category itself; the plain one needs it in the text.
            val text = if (SmsNotifier.isRich(summary)) hint else listOfNotNull(SmsNotifier.categoryName(summary), hint).joinToString(" · ")
            SmsNotifier.notifySuggestion(ctx, smsId, summary, text)
          }
          Result.success()
        }
        code == 401 || code == 403 -> { SmsNotifier.notifySignedOut(ctx); Result.success() }
        code == 409 && action == Action.UNDO -> {
          SmsNotifier.notifyResult(ctx, smsId, "Couldn't undo: ${original.optString("title")}", message ?: "It was already changed in Pika", "pika://sms/$smsId")
          Result.success()
        }
        // Already confirmed or dismissed elsewhere: nothing left to do.
        code == 409 -> { SmsNotifier.cancel(ctx, smsId); Result.success() }
        code >= 500 && runAttemptCount < 2 -> Result.retry()
        else -> {
          SmsNotifier.notifyResult(
            ctx, smsId, "Couldn't process: ${original.optString("title")}",
            message ?: "Tap to review it in Pika", "pika://sms/$smsId",
          )
          Result.success()
        }
      }
    } catch (e: Exception) {
      if (runAttemptCount < 2) Result.retry()
      else {
        SmsNotifier.notifyResult(ctx, smsId, "Couldn't send: ${original.optString("title")}", "Tap to review it in Pika", "pika://sms/$smsId")
        Result.success()
      }
    } finally {
      conn.disconnect()
    }
  }

  /**
   * The reply's summary over the card we had. The reply endpoint sends the category as a
   * name; keep our category object when the name is unchanged, else a name-only one.
   */
  private fun merge(original: JSONObject, reply: JSONObject?): JSONObject {
    val out = JSONObject(original.toString())
    if (reply == null) return out
    for (key in reply.keys()) {
      val value = reply.opt(key)
      if (key == "category" && value !is JSONObject) {
        val name = (value as? String)?.trim()?.takeIf { it.isNotEmpty() }
        val current = original.optJSONObject("category")
        when {
          name == null -> out.put("category", JSONObject.NULL)
          current?.optString("name") == name -> Unit
          else -> out.put("category", JSONObject().put("name", name))
        }
      } else {
        out.put(key, value)
      }
    }
    return out
  }

  /** The pick's category, with the tile colour from the card's own when it's the same one (older servers left it out of picks). */
  private fun withBgColor(pick: JSONObject?, current: JSONObject?): JSONObject? {
    if (pick == null || pickString(pick, "bgColor") != null || current == null) return pick
    val bg = pickString(current, "bgColor") ?: return pick
    return if (pickString(current, "id") == pickString(pick, "id")) JSONObject(pick.toString()).put("bgColor", bg) else pick
  }

  private fun pickString(o: JSONObject, key: String): String? =
    if (o.isNull(key)) null else o.optString(key).trim().takeIf { it.isNotEmpty() }

  private fun transactionId(json: JSONObject): String? = when (val t = json.opt("transaction")) {
    is JSONObject -> t.optString("id").takeIf { it.isNotBlank() }
    is String -> t.takeIf { it.isNotBlank() }
    is Number -> t.toString()
    else -> null
  }

  companion object {
    private const val KEY_ID = "id"
    private const val KEY_ACTION = "action"
    private const val KEY_SUMMARY = "summary"
    private const val KEY_TEXT = "text"
    private const val KEY_PICK = "pick"
    // WorkManager input is capped at 10 KB; leave room for the other keys.
    private const val MAX_SUMMARY_CHARS = 6_000

    fun enqueue(context: Context, action: Action, smsId: String, summary: String, text: String?, pick: String? = null) {
      val request = OneTimeWorkRequestBuilder<SmsActionWorker>()
        .setInputData(
          workDataOf(
            KEY_ID to smsId,
            KEY_ACTION to action.name,
            KEY_SUMMARY to fit(summary),
            KEY_TEXT to text?.take(1_000),
            KEY_PICK to pick?.take(1_000),
          ),
        )
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
        .build()
      // One action per SMS at a time; a new reply replaces one still waiting.
      WorkManager.getInstance(context).enqueueUniqueWork("pika-sms-action-$smsId", ExistingWorkPolicy.REPLACE, request)
    }

    /** Drops the bulkiest optional parts of a summary that wouldn't fit in the work input. */
    private fun fit(summary: String): String {
      if (summary.length <= MAX_SUMMARY_CHARS) return summary
      val json = runCatching { JSONObject(summary) }.getOrNull() ?: return "{}"
      for (key in listOf("picks", "possibleDuplicate", "tags", "person")) {
        json.remove(key)
        if (json.toString().length <= MAX_SUMMARY_CHARS) return json.toString()
      }
      return JSONObject().put("amount", json.opt("amount")).put("type", json.opt("type")).put("title", json.opt("title")).toString()
    }
  }
}
