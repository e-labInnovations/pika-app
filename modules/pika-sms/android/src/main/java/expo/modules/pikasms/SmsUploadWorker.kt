package expo.modules.pikasms

import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * Fallback for SMS the receiver could not upload on the spot (no network, server
 * slow or down) and for the app's inbox catch-up. WorkManager waits for a network,
 * survives reboots and retries with backoff. Expedited, so Android runs it now
 * rather than at its next maintenance window.
 */
class SmsUploadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

  override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
    when (SmsUploader.upload(applicationContext, readTimeoutMs = 60_000)) {
      SmsUploader.Outcome.RETRY -> Result.retry()
      // DONE, or FAILED with nothing a retry would fix (signed out, rejected).
      else -> Result.success()
    }
  }

  // Expedited work runs as a foreground service below Android 12, which needs a notification.
  override suspend fun getForegroundInfo(): ForegroundInfo {
    val notification = SmsNotifier.syncing(applicationContext)
    return if (Build.VERSION.SDK_INT >= 29) {
      ForegroundInfo(SmsNotifier.SYNCING_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      ForegroundInfo(SmsNotifier.SYNCING_ID, notification)
    }
  }

  companion object {
    private const val WORK_NAME = "pika-sms-upload"

    fun schedule(context: Context) {
      val request = OneTimeWorkRequestBuilder<SmsUploadWorker>()
        .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
        .build()
      // APPEND_OR_REPLACE: an SMS arriving mid-upload still gets its own run afterwards.
      WorkManager.getInstance(context).enqueueUniqueWork(WORK_NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
    }
  }
}
