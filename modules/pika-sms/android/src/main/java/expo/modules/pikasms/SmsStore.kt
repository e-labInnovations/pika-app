package expo.modules.pikasms

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** One SMS waiting to be sent to the server. */
data class QueuedSms(val key: String, val sender: String, val body: String, val receivedAt: Long) {
  fun toJson(): JSONObject = JSONObject()
    .put("key", key).put("sender", sender).put("body", body).put("receivedAt", receivedAt)

  companion object {
    fun fromJson(o: JSONObject) =
      QueuedSms(o.getString("key"), o.getString("sender"), o.getString("body"), o.getLong("receivedAt"))

    /** Stable per message, so the same SMS seen by the receiver and the inbox scan queues once. */
    fun keyFor(sender: String, body: String, receivedAt: Long) =
      "${sender.uppercase()}|${receivedAt / 60_000}|${body.hashCode()}"
  }
}

/**
 * Config the JS side hands over (API URL, session token, sender filter, on/off) and
 * the queue of SMS not yet accepted by the server. App-private SharedPreferences: the
 * receiver and the worker run without the JS runtime, so they can't reach SecureStore.
 */
class SmsStore(context: Context) {
  private val prefs: SharedPreferences =
    context.applicationContext.getSharedPreferences("pika_sms", Context.MODE_PRIVATE)

  var enabled: Boolean
    get() = prefs.getBoolean("enabled", false)
    set(v) = prefs.edit().putBoolean("enabled", v).apply()

  var apiUrl: String?
    get() = prefs.getString("apiUrl", null)
    set(v) = prefs.edit().putString("apiUrl", v).apply()

  var token: String?
    get() = prefs.getString("token", null)
    set(v) = prefs.edit().putString("token", v).apply()

  var senders: List<String>
    get() = prefs.getString("senders", "")!!.split(',').map { it.trim() }.filter { it.isNotEmpty() }
    set(v) = prefs.edit().putString("senders", v.joinToString(",")).apply()

  /** When the last inbox scan ran, so the next one only reads newer messages. */
  var lastInboxScan: Long
    get() = prefs.getLong("lastInboxScan", 0L)
    set(v) = prefs.edit().putLong("lastInboxScan", v).apply()

  /** When the receiver last caught a bank SMS: 0 means it has never run in the background. */
  var lastReceivedAt: Long
    get() = prefs.getLong("lastReceivedAt", 0L)
    set(v) = prefs.edit().putLong("lastReceivedAt", v).apply()

  /** When the server last accepted an upload. */
  var lastUploadAt: Long
    get() = prefs.getLong("lastUploadAt", 0L)
    set(v) = prefs.edit().putLong("lastUploadAt", v).apply()

  /** Forward "money received" notifications from Google Pay / PhonePe (UpiNotificationListener). */
  var upiAppsEnabled: Boolean
    get() = prefs.getBoolean("upiAppsEnabled", false)
    set(v) = prefs.edit().putBoolean("upiAppsEnabled", v).apply()

  /** When the listener last forwarded a UPI app notification; 0 = never. */
  var lastUpiAt: Long
    get() = prefs.getLong("lastUpiAt", 0L)
    set(v) = prefs.edit().putLong("lastUpiAt", v).apply()

  /** Evening notification of SMS still waiting for review (SmsDigest). */
  var digestEnabled: Boolean
    get() = prefs.getBoolean("digestEnabled", true)
    set(v) = prefs.edit().putBoolean("digestEnabled", v).apply()

  /** Local day ("yyyy-MM-dd") the digest last ran, so the catch-up from the listener runs once a day. */
  var lastDigestDay: String?
    get() = prefs.getString("lastDigestDay", null)
    set(v) = prefs.edit().putString("lastDigestDay", v).apply()

  /**
   * Local day a digest notification was actually posted (phone's or pushed). lastDigestDay
   * also marks days the phone's digest ran without posting (nothing pending, server error),
   * so the pushed digest uses this one to decide whether it may make a sound.
   */
  var digestPostedDay: String?
    get() = prefs.getString("digestPostedDay", null)
    set(v) = prefs.edit().putString("digestPostedDay", v).apply()

  /**
   * The FCM token the server last accepted (POST /api/push/register) for the signed-in
   * user; null when this phone isn't registered (never, or signed out).
   */
  var pushToken: String?
    get() = prefs.getString("pushToken", null)
    set(v) = prefs.edit().putString("pushToken", v).apply()

  /** When the app last registered the push token with the server; 0 = never. */
  var pushRegisteredAt: Long
    get() = prefs.getLong("pushRegisteredAt", 0L)
    set(v) = prefs.edit().putLong("pushRegisteredAt", v).apply()

  /** When a server push last arrived; 0 = never. */
  var lastPushAt: Long
    get() = prefs.getLong("lastPushAt", 0L)
    set(v) = prefs.edit().putLong("lastPushAt", v).apply()

  /**
   * When the server's silent wake-up push (`sms_sync`: no bank SMS uploaded for a while)
   * last arrived and ran the inbox catch-up; 0 = never.
   */
  var lastServerWakeAt: Long
    get() = prefs.getLong("lastServerWakeAt", 0L)
    set(v) = prefs.edit().putLong("lastServerWakeAt", v).apply()

  /**
   * The server is sending pushes to this phone: registered, and one arrived in the last
   * 8 days (the Sunday summary alone arrives weekly). Then the server sends the 9 pm
   * digest and the phone's own one stands down; if pushes stop (server without Firebase
   * credentials, token dropped), the phone's digest comes back by itself.
   */
  fun serverPushActive(now: Long = System.currentTimeMillis()): Boolean =
    !pushToken.isNullOrBlank() && lastPushAt > 0 && now - lastPushAt < PUSH_ACTIVE_MS

  /** The balance check (`asOf`) last notified for an account, so each mismatch notifies once. */
  fun lastBalanceAlert(accountId: String): String? = prefs.getString("balanceAlert.$accountId", null)

  fun setLastBalanceAlert(accountId: String, asOf: String) =
    prefs.edit().putString("balanceAlert.$accountId", asOf).apply()

  fun matchesSender(address: String?): Boolean {
    if (address.isNullOrBlank()) return false
    val a = address.uppercase()
    // The listener's pseudo-senders match only exactly and only with the switch on; as a
    // substring they'd pull in real SMS like "VM-GPAYIN" (OTPs, promos) that the server ignores.
    val upi = UpiNotificationListener.PACKAGES.values
    if (a in upi) return upiAppsEnabled
    return senders.any { s -> s.uppercase().let { p -> p !in upi && a.contains(p) } }
  }

  @Synchronized
  fun queue(): List<QueuedSms> {
    val arr = JSONArray(prefs.getString("queue", "[]"))
    return (0 until arr.length()).map { QueuedSms.fromJson(arr.getJSONObject(it)) }
  }

  /** Adds messages not already queued. Returns how many were new. */
  @Synchronized
  fun enqueue(items: List<QueuedSms>): Int {
    val current = queue().toMutableList()
    val keys = current.map { it.key }.toHashSet()
    val fresh = items.filter { keys.add(it.key) }
    if (fresh.isEmpty()) return 0
    current.addAll(fresh)
    // Bounded: if the server is unreachable for weeks, keep the newest.
    val kept = current.sortedBy { it.receivedAt }.takeLast(MAX_QUEUE)
    save(kept)
    return fresh.size
  }

  @Synchronized
  fun remove(keys: Collection<String>) {
    if (keys.isEmpty()) return
    val drop = keys.toHashSet()
    save(queue().filterNot { drop.contains(it.key) })
  }

  private fun save(items: List<QueuedSms>) {
    val arr = JSONArray()
    items.forEach { arr.put(it.toJson()) }
    prefs.edit().putString("queue", arr.toString()).apply()
  }

  companion object {
    const val MAX_QUEUE = 500
    const val PUSH_ACTIVE_MS = 8L * 24 * 60 * 60 * 1000
  }
}
