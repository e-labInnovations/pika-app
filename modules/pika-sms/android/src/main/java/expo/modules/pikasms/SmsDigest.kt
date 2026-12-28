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
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The evening reminder: at 21:00 local, one notification listing the bank SMS still
 * waiting for review (GET /api/sms/digest), with "Add all N" for the complete ones.
 * A force-stop cancels WorkManager jobs, so the notification listener, which Android
 * keeps bound, also runs it (catchUp) when it's past 21:00 and today's hasn't run.
 */
object SmsDigest {
  const val HOUR = 21
  private const val WORK_NAME = "pika-sms-digest"
  private val running = AtomicBoolean(false)

  fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

  /** Milliseconds from `now` to the next 21:00 (tomorrow's when it's already past). */
  fun delayToNext(now: Calendar = Calendar.getInstance()): Long {
    val next = (now.clone() as Calendar).apply {
      set(Calendar.HOUR_OF_DAY, HOUR)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    if (!next.after(now)) next.add(Calendar.DAY_OF_YEAR, 1)
    return next.timeInMillis - now.timeInMillis
  }

  fun schedule(context: Context, policy: ExistingWorkPolicy = ExistingWorkPolicy.REPLACE) {
    val request = OneTimeWorkRequestBuilder<SmsDigestWorker>()
      .setInitialDelay(delayToNext(), TimeUnit.MILLISECONDS)
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      .setBackoffCriteria(BackoffPolicy.LINEAR, 10, TimeUnit.MINUTES)
      .build()
    WorkManager.getInstance(context).enqueueUniqueWork(WORK_NAME, policy, request)
  }

  fun cancel(context: Context) {
    WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
  }

  /** From the listener: run tonight's digest now if the worker didn't (force-stopped app). */
  fun catchUp(context: Context) {
    val app = context.applicationContext
    val store = SmsStore(app)
    if (!store.enabled || !store.digestEnabled || store.token.isNullOrBlank() || store.serverPushActive()) return
    if (!isEvening() || store.lastDigestDay == today() || running.get()) return
    Thread {
      val done = runCatching { run(app) }.getOrDefault(false)
      // Done: tomorrow's in place of tonight's. Failed: KEEP leaves a pending worker and its
      // retry alone, and only queues tomorrow's when a force-stop left none.
      runCatching { schedule(app, if (done) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP) }
    }.start()
  }

  private fun isEvening() = Calendar.getInstance().get(Calendar.HOUR_OF_DAY) >= HOUR

  /**
   * Fetches the digest and posts it. False only when a retry could help (network or
   * server error); signed out, an older server without the endpoint, too early, already
   * shown today, or sent by the server as a push all count as done.
   */
  fun run(context: Context): Boolean {
    val store = SmsStore(context)
    val apiUrl = store.apiUrl
    val token = store.token
    if (!store.enabled || !store.digestEnabled || apiUrl.isNullOrBlank() || token.isNullOrBlank()) return true
    // A worker held back past midnight (phone off, no network) waits for the next evening.
    if (!isEvening() || store.lastDigestDay == today()) return true
    // The server pushes tonight's digest (PikaPush); the chain of workers stays queued so
    // the phone takes over again if those pushes stop.
    if (store.serverPushActive()) return true
    if (!running.compareAndSet(false, true)) return true
    try {
      val (code, json) = fetch(apiUrl, token, 30_000)
      return when {
        code == 200 && json != null -> {
          store.lastDigestDay = today()
          if (json.optInt("pending") > 0) SmsNotifier.notifyDigest(context, json) else SmsNotifier.cancelDigest(context)
          true
        }
        code < 0 || code >= 500 -> false
        // Signed out (401/403) or a server without the endpoint: skip tonight, quietly.
        else -> {
          store.lastDigestDay = today()
          true
        }
      }
    } finally {
      running.set(false)
    }
  }

  /** GET /api/sms/digest: (200, body), (status, null), or (-1, null) for a network error. */
  fun fetch(apiUrl: String, token: String, readTimeoutMs: Int): Pair<Int, JSONObject?> {
    val conn = try {
      (URL(apiUrl.trimEnd('/') + "/api/sms/digest").openConnection() as HttpURLConnection).apply {
        requestMethod = "GET"
        connectTimeout = minOf(15_000, readTimeoutMs)
        readTimeout = readTimeoutMs
        setRequestProperty("Authorization", "JWT $token")
        setRequestProperty("X-Pika-Client", "app")
      }
    } catch (e: Exception) {
      return -1 to null
    }
    return try {
      val code = conn.responseCode
      if (code == 200) code to JSONObject(conn.inputStream.bufferedReader().use { it.readText() }) else code to null
    } catch (e: Exception) {
      -1 to null
    } finally {
      conn.disconnect()
    }
  }
}

/** Runs the digest at 21:00, then queues tomorrow's. */
class SmsDigestWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
    val ok = runCatching { SmsDigest.run(applicationContext) }.getOrDefault(false)
    if (!ok && runAttemptCount < 2) return@withContext Result.retry()
    // REPLACE ends this (finished) run and leaves tomorrow's in its place.
    if (SmsStore(applicationContext).let { it.enabled && it.digestEnabled }) SmsDigest.schedule(applicationContext)
    Result.success()
  }
}

/** "Add all N" on the digest: POST /api/sms/confirm-complete, then the outcome in its place. */
class SmsConfirmAllWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
    val ctx = applicationContext
    val pending = inputData.getInt(KEY_PENDING, 0)
    val store = SmsStore(ctx)
    val apiUrl = store.apiUrl
    val token = store.token
    if (apiUrl.isNullOrBlank() || token.isNullOrBlank()) {
      SmsNotifier.cancelDigest(ctx)
      SmsNotifier.notifySignedOut(ctx)
      return@withContext Result.success()
    }
    val conn = (URL(apiUrl.trimEnd('/') + "/api/sms/confirm-complete").openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      connectTimeout = 15_000
      // One confirmation per SMS on the server.
      readTimeout = 120_000
      doOutput = true
      setRequestProperty("Content-Type", "application/json")
      setRequestProperty("Authorization", "JWT $token")
      setRequestProperty("X-Pika-Client", "app")
    }
    try {
      conn.outputStream.use { it.write("{}".toByteArray()) }
      val code = conn.responseCode
      when {
        code == 200 -> {
          val json = runCatching { JSONObject(conn.inputStream.bufferedReader().use { it.readText() }) }.getOrDefault(JSONObject())
          val confirmed = json.optInt("confirmed")
          val failed = json.optInt("failed")
          if (runAttemptCount > 0 && confirmed == 0 && failed == 0) {
            // An earlier attempt may have added them all before its response was lost (read
            // timeout); the server is idempotent, so 0/0 says nothing about what's left.
            SmsNotifier.notifyDigestResult(ctx, "Done", "Tap to review in Pika")
          } else {
            SmsNotifier.notifyConfirmedAll(ctx, confirmed, failed, pending)
          }
          Result.success()
        }
        code == 401 || code == 403 -> {
          SmsNotifier.cancelDigest(ctx)
          SmsNotifier.notifySignedOut(ctx)
          Result.success()
        }
        code >= 500 && runAttemptCount < 2 -> Result.retry()
        else -> {
          SmsNotifier.notifyDigestResult(ctx, "Couldn't add them", "Tap to review them in Pika")
          Result.success()
        }
      }
    } catch (e: Exception) {
      if (runAttemptCount < 2) Result.retry()
      else {
        SmsNotifier.notifyDigestResult(ctx, "Couldn't add them", "Tap to review them in Pika")
        Result.success()
      }
    } finally {
      conn.disconnect()
    }
  }

  companion object {
    private const val KEY_PENDING = "pending"

    fun enqueue(context: Context, pending: Int) {
      val request = OneTimeWorkRequestBuilder<SmsConfirmAllWorker>()
        .setInputData(workDataOf(KEY_PENDING to pending))
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
        .build()
      // A second tap while the first is still out is the same request; keep the first.
      WorkManager.getInstance(context).enqueueUniqueWork("pika-sms-confirm-all", ExistingWorkPolicy.KEEP, request)
    }
  }
}
