package expo.modules.pikasms

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock

/**
 * One upload of the queue to POST /api/sms/ingest, then the notifications. Shared by
 * the receiver (straight away, while Android keeps the process up for it) and the
 * WorkManager fallback. Uploads never overlap: the server answers a re-sent SMS with
 * `exists` and no summary, so a second, concurrent upload of the same batch would
 * swallow its notification.
 */
object SmsUploader {
  enum class Outcome { DONE, RETRY, FAILED }

  private const val BATCH = 100
  private val lock = ReentrantLock()

  /**
   * `readTimeoutMs` and `waitMs`: the receiver must finish inside Android's broadcast
   * limit, so it waits only briefly for an upload already running and otherwise leaves
   * the SMS to the worker (RETRY), which queues behind that upload.
   */
  fun upload(context: Context, readTimeoutMs: Int, waitMs: Long? = null): Outcome {
    if (waitMs == null) lock.lock() else if (!lock.tryLock(waitMs, TimeUnit.MILLISECONDS)) return Outcome.RETRY
    try {
      // The receiver (waitMs set) sends one batch; the worker drains the queue.
      return uploadLocked(context, readTimeoutMs, oneBatch = waitMs != null)
    } finally {
      lock.unlock()
    }
  }

  private fun uploadLocked(context: Context, readTimeoutMs: Int, oneBatch: Boolean): Outcome {
    val store = SmsStore(context)
    val apiUrl = store.apiUrl
    val token = store.token
    if (!store.enabled || apiUrl.isNullOrBlank() || token.isNullOrBlank()) return Outcome.DONE

    // Loop so a burst (or a backlog) goes out in one go, a batch at a time.
    while (true) {
      val batch = store.queue().take(BATCH)
      if (batch.isEmpty()) return Outcome.DONE
      val outcome = send(context, store, apiUrl, token, batch, readTimeoutMs)
      if (outcome != Outcome.DONE) return outcome
      if (oneBatch) return if (store.queue().isEmpty()) Outcome.DONE else Outcome.RETRY
    }
  }

  private fun send(
    context: Context,
    store: SmsStore,
    apiUrl: String,
    token: String,
    batch: List<QueuedSms>,
    readTimeoutMs: Int,
  ): Outcome {
    val payload = JSONObject().put("messages", JSONArray().apply {
      batch.forEach {
        put(JSONObject().put("sender", it.sender).put("body", it.body).put("receivedAt", iso(it.receivedAt)))
      }
    })
    val conn = (URL(apiUrl.trimEnd('/') + "/api/sms/ingest").openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      connectTimeout = 10_000
      readTimeout = readTimeoutMs
      doOutput = true
      setRequestProperty("Content-Type", "application/json")
      setRequestProperty("Authorization", "JWT $token")
      setRequestProperty("X-Pika-Client", "app")
    }
    return try {
      conn.outputStream.use { it.write(payload.toString().toByteArray()) }
      when (val code = conn.responseCode) {
        200 -> {
          val body = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
          val results = body.optJSONArray("results") ?: JSONArray()
          store.remove(batch.map { it.key })
          store.lastUploadAt = System.currentTimeMillis()
          SmsNotifier.notifyPending(context, results)
          // Older servers send no balanceAlerts; a bad one must not undo the upload.
          runCatching { SmsNotifier.notifyBalanceAlerts(context, body.optJSONArray("balanceAlerts"), currencyOf(results)) }
          Outcome.DONE
        }
        // Session expired or revoked: keep the queue, the app re-sends once it has a new token.
        401, 403 -> {
          SmsNotifier.notifySignedOut(context)
          Outcome.FAILED
        }
        // Bad input would fail forever; drop the batch rather than block the queue.
        400 -> {
          store.remove(batch.map { it.key })
          Outcome.DONE
        }
        else -> if (code >= 500) Outcome.RETRY else Outcome.FAILED
      }
    } catch (e: Exception) {
      Outcome.RETRY
    } finally {
      conn.disconnect()
    }
  }

  /** The user's currency, from any summary in the response (balance alerts carry none). */
  private fun currencyOf(results: JSONArray): String? =
    (0 until results.length()).firstNotNullOfOrNull { i ->
      results.optJSONObject(i)?.optJSONObject("summary")?.let { s ->
        if (s.isNull("currency")) null else s.optString("currency").takeIf { it.isNotBlank() }
      }
    }

  private fun iso(ms: Long): String =
    SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(ms))
}
