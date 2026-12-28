package expo.modules.pikasms

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.BackgroundColorSpan
import android.text.style.ForegroundColorSpan
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal
import java.text.DateFormat
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.text.SimpleDateFormat
import java.util.Currency
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * "−₹45.00 · Hotel Akshay" as a card that looks like the transaction in the app:
 * category tile, title, category · account and the amount; expanded adds date, person,
 * tags, split, duplicate and unusual-amount warnings and up to three one-tap picks.
 * Reply describes it in words, Add confirms a complete suggestion, Undo reverses an
 * auto-confirm. A summary
 * from an older server (no `date` / `currency`) gets the plain notification. Every
 * notify() is behind canNotify(), hence the MissingPermission suppression.
 */
@SuppressLint("MissingPermission")
object SmsNotifier {
  // High importance, so a suggestion pops up over the screen. A channel's importance
  // can't be raised after creation, hence a new id; the old one is deleted.
  private const val CHANNEL = "sms_capture_alerts"
  private const val OLD_CHANNEL = "sms_capture"
  private const val SYNC_CHANNEL = "sms_capture_sync"
  const val SYNCING_ID = 41_002
  private const val SIGNED_OUT_ID = 41_000
  private const val SUMMARY_ID = 41_001
  private const val AUTO_SUMMARY_ID = 41_003
  private const val DIGEST_ID = 41_004
  private const val MAX_DIGEST_LINES = 5
  private const val MAX_SEPARATE = 3
  private const val MAX_INBOX_LINES = 6
  private const val MAX_PICKS = 3
  // Icons and avatars may delay a batch of notifications by at most this, in total.
  const val ICON_BUDGET_MS = 3_000L

  private const val EXPENSE = 0xFFEF4444.toInt()
  private const val INCOME = 0xFF10B981.toInt()
  private const val TRANSFER = 0xFF6366F1.toInt()
  private const val WARN = 0xFFF59E0B.toInt()
  private const val DEFAULT_CATEGORY = 0xFFF59E0B.toInt()
  private const val WHITE = 0xFFFFFFFF.toInt()
  private val AVATAR_COLORS = intArrayOf(
    0xFF6366F1.toInt(), 0xFF0EA5E9.toInt(), 0xFF10B981.toInt(), 0xFFF59E0B.toInt(),
    0xFFEC4899.toInt(), 0xFF8B5CF6.toInt(), 0xFF14B8A6.toInt(), 0xFFEF4444.toInt(),
  )
  private val PICK_IDS = arrayOf(
    Triple(R.id.pika_pick1, R.id.pika_pick1_icon, R.id.pika_pick1_label),
    Triple(R.id.pika_pick2, R.id.pika_pick2_icon, R.id.pika_pick2_label),
    Triple(R.id.pika_pick3, R.id.pika_pick3_icon, R.id.pika_pick3_label),
  )

  fun notificationId(smsId: String) = smsId.hashCode()

  /** Entry point for SmsUploader: one notification per new SMS, or one summary for a burst. */
  fun notifyPending(context: Context, results: JSONArray) {
    val all = (0 until results.length()).mapNotNull { results.optJSONObject(it) }.filter { it.optJSONObject("summary") != null }
    // "auto": confirmed on arrival because the merchant is trusted.
    val pending = all.filter { it.optString("status") == "pending" }
    val auto = all.filter { it.optString("status") == "auto" }
    if ((pending.isEmpty() && auto.isEmpty()) || !canNotify(context)) return
    ensureChannel(context)
    val nm = NotificationManagerCompat.from(context)
    val deadline = SystemClock.elapsedRealtime() + ICON_BUDGET_MS

    if (auto.size > MAX_SEPARATE) {
      nm.notify(AUTO_SUMMARY_ID, inbox(context, "${auto.size} added automatically", "Undo any of them from Home", auto).build())
    } else {
      for (r in auto) {
        val id = r.optString("id")
        nm.notify(notificationId(id), autoAdded(context, id, r.getJSONObject("summary"), str(r, "transaction"), deadline).build())
      }
    }
    if (pending.isEmpty()) return

    if (pending.size > MAX_SEPARATE) {
      nm.notify(SUMMARY_ID, inbox(context, "${pending.size} bank SMS to review", "Tap to confirm them in Pika", pending).build())
      return
    }
    for (r in pending) {
      val id = r.optString("id")
      nm.notify(notificationId(id), suggestion(context, id, r.getJSONObject("summary"), "Tap to review, or reply with what it was", null, deadline).build())
    }
  }

  /** A pending SMS again (after a reply or an Undo), with its picks, Reply and, when complete, Add. */
  fun notifySuggestion(context: Context, smsId: String, summary: JSONObject, text: String) {
    if (!canNotify(context)) return
    ensureChannel(context)
    val deadline = SystemClock.elapsedRealtime() + ICON_BUDGET_MS
    NotificationManagerCompat.from(context).notify(
      notificationId(smsId),
      suggestion(context, smsId, summary, text, text, deadline).setOnlyAlertOnce(true).build(),
    )
  }

  /** Confirmed from the notification: the card without actions, opening the transaction. */
  fun notifyAdded(context: Context, smsId: String, summary: JSONObject, transactionId: String?) {
    if (!canNotify(context)) return
    ensureChannel(context)
    val uri = transactionId?.let { "pika://transactions/$it" } ?: "pika://sms/$smsId"
    val builder = if (isRich(summary)) {
      rich(context, smsId, summary, uri, "Saved in Pika", picks = false, added = true, deadline = SystemClock.elapsedRealtime() + ICON_BUDGET_MS)
    } else {
      base(context, "Added: ${summary.optString("title")} · ${money(summary)}", categoryOf(summary)?.name ?: "Saved in Pika", uri)
    }
    NotificationManagerCompat.from(context).notify(notificationId(smsId), builder.setOnlyAlertOnce(true).build())
  }

  fun notifyResult(context: Context, smsId: String, title: String, text: String, uri: String = "pika://sms") {
    if (!canNotify(context)) return
    ensureChannel(context)
    NotificationManagerCompat.from(context).notify(notificationId(smsId), base(context, title, text, uri).build())
  }

  /** Replaces the notification while a reply, Add, pick or Undo is being sent (stops the inline reply spinner). */
  fun notifySending(context: Context, smsId: String, title: String, text: String = "Sending…") {
    if (!canNotify(context)) return
    ensureChannel(context)
    NotificationManagerCompat.from(context).notify(
      notificationId(smsId),
      base(context, title, text, "pika://sms/$smsId").setOnlyAlertOnce(true).setSilent(true).build(),
    )
  }

  /** Shown only while an expedited upload runs as a foreground service (Android 11 and older). */
  fun syncing(context: Context): android.app.Notification {
    if (Build.VERSION.SDK_INT >= 26) {
      val nm = context.getSystemService(NotificationManager::class.java)
      if (nm.getNotificationChannel(SYNC_CHANNEL) == null) {
        nm.createNotificationChannel(NotificationChannel(SYNC_CHANNEL, "Bank SMS sync", NotificationManager.IMPORTANCE_MIN))
      }
    }
    return NotificationCompat.Builder(context, SYNC_CHANNEL)
      .setSmallIcon(smallIcon(context))
      .setContentTitle("Syncing bank SMS")
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .setSilent(true)
      .build()
  }

  fun cancel(context: Context, smsId: String) = NotificationManagerCompat.from(context).cancel(notificationId(smsId))

  /**
   * The evening digest: "4 bank SMS to review · ₹1,250.00", the newest five as lines,
   * and "Add all N" when some are complete.
   */
  /**
   * `uri`: the tap target (a server push's carries its push-log id, see PikaPush.withOpenTag);
   * `logId`: that push's id, reported as opened when "Add all" is used without opening Pika.
   */
  fun notifyDigest(context: Context, digest: JSONObject, silent: Boolean = false, uri: String = "pika://sms", logId: String? = null) {
    if (!canNotify(context)) return
    ensureChannel(context)
    val pending = digest.optInt("pending")
    val complete = digest.optInt("complete").coerceAtMost(pending)
    val currency = str(digest, "currency")
    val total = str(digest, "total")
    val title = "$pending bank SMS to review" +
      (if (total != null && (decimal(total)?.signum() ?: 0) != 0) " · ${amount(total, currency)}" else "")
    val text = if (complete > 0) "$complete ready to add. Tap to review" else "Tap to review them in Pika"

    val style = NotificationCompat.InboxStyle().setBigContentTitle(title)
    val items = digest.optJSONArray("items") ?: JSONArray()
    var lines = 0
    for (i in 0 until items.length()) {
      if (lines >= MAX_DIGEST_LINES) break
      val item = items.optJSONObject(i) ?: continue
      style.addLine(headline(JSONObject(item.toString()).put("currency", currency ?: JSONObject.NULL)))
      lines++
    }
    if (pending > lines && lines > 0) style.setSummaryText("+${pending - lines} more")

    val builder = base(context, title, text, uri).setStyle(style).setNumber(pending)
    if (complete > 0) {
      val intent = Intent(context, SmsActionReceiver::class.java)
        .setAction(SmsActionReceiver.ACTION_CONFIRM_ALL)
        .putExtra(SmsActionReceiver.EXTRA_PENDING, pending)
        .putExtra(SmsActionReceiver.EXTRA_COMPLETE, complete)
        .putExtra(SmsActionReceiver.EXTRA_LOG_ID, logId)
      val pi = PendingIntent.getBroadcast(context, DIGEST_ID, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      builder.addAction(NotificationCompat.Action.Builder(0, "Add all $complete", pi).build())
    }
    builder.addAction(openAction(context, uri))
    // Silent: the server's push updating a digest the phone already showed tonight.
    if (silent) builder.setSilent(true)
    NotificationManagerCompat.from(context).notify(DIGEST_ID, builder.build())
    SmsStore(context).digestPostedDay = SmsDigest.today()
  }

  fun notifyDigestSending(context: Context, text: String) {
    if (!canNotify(context)) return
    ensureChannel(context)
    NotificationManagerCompat.from(context).notify(
      DIGEST_ID,
      base(context, "Bank SMS", text).setOnlyAlertOnce(true).setSilent(true).build(),
    )
  }

  fun notifyDigestResult(context: Context, title: String, text: String) {
    if (!canNotify(context)) return
    ensureChannel(context)
    NotificationManagerCompat.from(context).notify(DIGEST_ID, base(context, title, text).setOnlyAlertOnce(true).build())
  }

  /** After "Add all": "Added 3" and, when some are still pending, "2 need a look". */
  fun notifyConfirmedAll(context: Context, confirmed: Int, failed: Int, pending: Int) {
    val left = (pending - confirmed).coerceAtLeast(failed)
    when {
      confirmed > 0 -> notifyDigestResult(
        context, "Added $confirmed",
        if (left > 0) "$left need a look. Tap to review" else "All caught up",
      )
      failed > 0 -> notifyDigestResult(context, "Couldn't add them", "Tap to review them in Pika")
      // Already confirmed elsewhere since the digest.
      else -> notifyDigestResult(context, "Nothing left to add", if (left > 0) "$left need a look. Tap to review" else "All caught up")
    }
  }

  fun cancelDigest(context: Context) = NotificationManagerCompat.from(context).cancel(DIGEST_ID)

  /**
   * A transaction saved somewhere else (web, MCP, Telegram, admin), pushed by the server:
   * the same card as a confirmed SMS, opening it, with no actions besides Open. `status`
   * is the server's line under the card; a summary without `date` / `currency` gets the
   * plain notification with the server's title and text.
   */
  fun notifyPushedTransaction(
    context: Context,
    id: Int,
    channel: String,
    summary: JSONObject?,
    uri: String,
    title: String,
    text: String,
    deadline: Long,
  ) {
    if (!canNotify(context)) return
    val builder = if (summary != null && isRich(summary)) {
      rich(context, "push:$id", summary, uri, text.ifBlank { null }, picks = false, added = true, deadline = deadline, channel = channel)
    } else {
      base(context, title, text, uri, channel).setStyle(NotificationCompat.BigTextStyle().bigText(text))
    }
    builder.addAction(openAction(context, uri))
    NotificationManagerCompat.from(context).notify(id, builder.build())
  }

  /**
   * "HDFC: ₹120.00 missing in Pika" for each account the server found out of step with the
   * bank's balance in the SMS: the gap only, never either balance. Each (account, asOf)
   * notifies once; Home has the details.
   */
  fun notifyBalanceAlerts(context: Context, alerts: JSONArray?, currency: String?) {
    if (alerts == null || alerts.length() == 0 || !canNotify(context)) return
    ensureChannel(context)
    val store = SmsStore(context)
    val nm = NotificationManagerCompat.from(context)
    for (i in 0 until alerts.length()) {
      val alert = alerts.optJSONObject(i) ?: continue
      val account = alert.optJSONObject("account") ?: continue
      val accountId = str(account, "id") ?: continue
      val name = str(account, "name") ?: "Account"
      val key = str(alert, "asOf") ?: str(alert, "bankBalance") ?: continue
      if (store.lastBalanceAlert(accountId) == key) continue
      // Never the balances themselves (privacy: the app hides them until "show"), only the
      // gap. difference = bank − Pika: above zero, Pika has too little.
      val diff = str(alert, "difference")?.let { decimal(it) }
        ?: run {
          val bank = str(alert, "bankBalance")?.let { decimal(it) }
          val pika = str(alert, "pikaBalance")?.let { decimal(it) }
          if (bank != null && pika != null) bank.subtract(pika) else null
        }
        ?: continue
      if (diff.signum() == 0) continue
      val short = diff.signum() > 0
      val title = "$name: ${amount(diff.toPlainString(), currency)} ${if (short) "missing in Pika" else "extra in Pika"}"
      val text = if (short) {
        "An income is missing or an expense is extra. Tap to find it."
      } else {
        "An expense is missing or an income is extra. Tap to find it."
      }
      nm.notify(
        "balance:$accountId".hashCode(),
        base(context, title, text, "pika://").setStyle(NotificationCompat.BigTextStyle().bigText(text)).build(),
      )
      store.setLastBalanceAlert(accountId, key)
    }
  }

  fun notifySignedOut(context: Context) {
    if (!canNotify(context)) return
    ensureChannel(context)
    NotificationManagerCompat.from(context).notify(
      SIGNED_OUT_ID,
      base(context, "Bank SMS waiting", "Open Pika to sign in again; they'll sync then").build(),
    )
  }

  /** "−₹1,250.00" / "+₹500.00" / "₹40.00" (transfer), in the user's currency. */
  fun money(summary: JSONObject): String {
    val sign = when (summary.optString("type")) {
      "income" -> "+"
      "expense" -> "\u2212"
      else -> ""
    }
    return sign + amount(str(summary, "amount"), str(summary, "currency"))
  }

  /** "Lunch · −₹45.00" for result and "Sending…" titles. */
  fun headline(summary: JSONObject): String = "${money(summary)} · ${summary.optString("title")}"

  fun isRich(summary: JSONObject) = summary.has("date") && summary.has("currency")

  fun categoryName(summary: JSONObject): String? = categoryOf(summary)?.name

  // ---- builders ------------------------------------------------------------------

  private fun suggestion(
    context: Context,
    smsId: String,
    summary: JSONObject,
    text: String,
    status: String?,
    deadline: Long,
  ): NotificationCompat.Builder {
    val uri = "pika://sms/$smsId"
    val builder = if (isRich(summary)) rich(context, smsId, summary, uri, status, picks = true, added = false, deadline = deadline)
    else base(context, headline(summary), text, uri)
    builder.addAction(replyAction(context, smsId, summary))
    if (summary.optBoolean("complete")) builder.addAction(broadcastAction(context, "Add", SmsActionReceiver.ACTION_CONFIRM, smsId, summary, 2))
    builder.addAction(openAction(context, uri))
    return builder
  }

  private fun autoAdded(context: Context, smsId: String, summary: JSONObject, transactionId: String?, deadline: Long): NotificationCompat.Builder {
    val uri = transactionId?.let { "pika://transactions/$it" } ?: "pika://sms/$smsId"
    val builder = if (isRich(summary)) rich(context, smsId, summary, uri, "Added automatically", picks = false, added = true, deadline = deadline)
    else base(context, "Added: ${summary.optString("title")} · ${money(summary)}", "Added automatically", uri)
    // After an Undo the SMS is pending again with this same suggestion, so it's complete.
    val undone = JSONObject(summary.toString()).put("complete", true)
    return builder
      .addAction(broadcastAction(context, "Undo", SmsActionReceiver.ACTION_UNDO, smsId, undone, 3))
      .addAction(openAction(context, uri))
  }

  private fun inbox(context: Context, title: String, text: String, items: List<JSONObject>): NotificationCompat.Builder {
    val style = NotificationCompat.InboxStyle().setBigContentTitle(title)
    items.take(MAX_INBOX_LINES).forEach { r -> r.optJSONObject("summary")?.let { style.addLine(headline(it)) } }
    if (items.size > MAX_INBOX_LINES) style.setSummaryText("+${items.size - MAX_INBOX_LINES} more")
    return base(context, title, text).setStyle(style).setNumber(items.size)
  }

  /** The card; `added` drops the "needs a category" hint and shows "Added · Category". */
  private fun rich(
    context: Context,
    smsId: String,
    summary: JSONObject,
    uri: String,
    status: String?,
    picks: Boolean,
    added: Boolean,
    deadline: Long,
    channel: String = CHANNEL,
  ): NotificationCompat.Builder {
    val store = SmsStore(context)
    val density = context.resources.displayMetrics.density
    val category = categoryOf(summary)
    val type = summary.optString("type")
    val tile = categoryTile(context, store.apiUrl, category, (36 * density).toInt(), deadline)
    val subtitle = subtitle(summary, category, type, added)
    val amountColor = when (type) {
      "income" -> INCOME
      "transfer" -> TRANSFER
      else -> EXPENSE
    }

    fun header(layout: Int) = RemoteViews(context.packageName, layout).apply {
      setImageViewBitmap(R.id.pika_tile, tile)
      setContentDescription(R.id.pika_tile, category?.name ?: "No category")
      setTextViewText(R.id.pika_title, summary.optString("title"))
      setTextViewText(R.id.pika_subtitle, subtitle)
      setTextViewText(R.id.pika_amount, money(summary))
      setTextColor(R.id.pika_amount, amountColor)
    }

    val collapsed = header(R.layout.pika_sms_collapsed)
    val headsUp = header(R.layout.pika_sms_collapsed)
    val expanded = header(R.layout.pika_sms_expanded)
    details(context, expanded, smsId, summary, status, picks, store, density, deadline)

    return base(context, headline(summary), subtitle.toString(), uri, channel)
      .setStyle(NotificationCompat.DecoratedCustomViewStyle())
      .setCustomContentView(collapsed)
      .setCustomHeadsUpContentView(headsUp)
      .setCustomBigContentView(expanded)
  }

  private fun details(
    context: Context,
    views: RemoteViews,
    smsId: String,
    summary: JSONObject,
    status: String?,
    withPicks: Boolean,
    store: SmsStore,
    density: Float,
    deadline: Long,
  ) {
    val source = when (str(summary, "source")) {
      "gpay" -> "Google Pay"
      "phonepe" -> "PhonePe"
      else -> null
    }
    line(views, R.id.pika_when, listOfNotNull(whenText(context, str(summary, "date")), source).joinToString(" · ").ifEmpty { null })

    val person = summary.optJSONObject("person")
    val personName = person?.let { str(it, "name") }
    if (person != null && personName != null) {
      val size = (20 * density).toInt()
      val photo = str(person, "avatarUrl")?.let { IconCache.avatar(context, store.apiUrl, store.token, it, size, deadline) }
      val avatar = photo ?: IconCache.tile(
        size, AVATAR_COLORS[(personName.hashCode() and 0x7FFFFFFF) % AVATAR_COLORS.size], null,
        IconCache.initials(personName), 0xFFFFFFFF.toInt(), circle = true,
      )
      views.setImageViewBitmap(R.id.pika_avatar, avatar)
      views.setTextViewText(R.id.pika_person, personName)
      views.setViewVisibility(R.id.pika_person_row, View.VISIBLE)
    }

    line(views, R.id.pika_tags, tags(summary.optJSONArray("tags")))

    val parts = summary.optJSONObject("split")?.optInt("parts") ?: 0
    line(views, R.id.pika_split, if (parts > 1) "Split $parts ways" else null)

    line(views, R.id.pika_duplicate, summary.optJSONObject("possibleDuplicate")?.let { d ->
      val dupAmount = amount(str(d, "amount"), str(summary, "currency"))
      val dupDate = parseIso(str(d, "date"))?.let { DateFormat.getDateInstance(DateFormat.MEDIUM).format(it) }
      "Possible duplicate: " + listOfNotNull(str(d, "title"), dupAmount, dupDate).joinToString(" · ")
    })

    line(views, R.id.pika_unusual, summary.optJSONObject("alert")?.let { a -> usualText(str(a, "usual"), str(summary, "currency")) })

    line(views, R.id.pika_status, status)

    // A pick confirms straight away, which needs an account to book it against.
    if (!withPicks || summary.optJSONObject("account") == null) return
    val picks = summary.optJSONArray("picks") ?: return
    var shown = 0
    for (i in 0 until picks.length()) {
      if (shown >= MAX_PICKS) break
      val pick = picks.optJSONObject(i) ?: continue
      val cat = category(pick.optJSONObject("category")) ?: continue
      if (cat.id == null) continue
      val label = str(pick, "label") ?: cat.name
      val (chip, iconId, labelId) = PICK_IDS[shown]
      views.setImageViewBitmap(iconId, categoryTile(context, store.apiUrl, cat, (18 * density).toInt(), deadline, circle = true))
      views.setTextViewText(labelId, label)
      views.setContentDescription(chip, "Add as $label")
      views.setOnClickPendingIntent(chip, pickIntent(context, smsId, summary, pick, shown))
      views.setViewVisibility(chip, View.VISIBLE)
      shown++
    }
    if (shown > 0) views.setViewVisibility(R.id.pika_picks, View.VISIBLE)
  }

  private fun line(views: RemoteViews, id: Int, text: CharSequence?) {
    if (text.isNullOrBlank()) return
    views.setTextViewText(id, text)
    views.setViewVisibility(id, View.VISIBLE)
  }

  private fun subtitle(summary: JSONObject, category: Category?, type: String, added: Boolean): CharSequence {
    val sb = SpannableStringBuilder()
    if (added) sb.append("Added")
    if (category != null) {
      if (sb.isNotEmpty()) sb.append(" · ")
      sb.append(category.name)
    } else if (!added && type != "transfer") {
      if (sb.isNotEmpty()) sb.append(" · ")
      val start = sb.length
      sb.append("Needs a category")
      sb.setSpan(ForegroundColorSpan(WARN), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    val account = summary.optJSONObject("account")?.let { str(it, "name") }
    val toAccount = summary.optJSONObject("toAccount")?.let { str(it, "name") }
    val accounts = when {
      type == "transfer" && account != null && toAccount != null -> "$account → $toAccount"
      else -> account
    }
    if (accounts != null) {
      if (sb.isNotEmpty()) sb.append(" · ")
      sb.append(accounts)
    }
    return sb
  }

  private fun tags(tags: JSONArray?): CharSequence? {
    if (tags == null || tags.length() == 0) return null
    val sb = SpannableStringBuilder()
    for (i in 0 until tags.length()) {
      val tag = tags.optJSONObject(i) ?: continue
      val name = str(tag, "name") ?: continue
      if (sb.isNotEmpty()) sb.append("  ")
      val start = sb.length
      // Like the app's chip: `color` (mostly white or black) on `bgColor`. Without a
      // background, a neutral colour would vanish in light or dark mode, so it's skipped.
      val bg = hex(str(tag, "bgColor"))
      val fg = hex(str(tag, "color"))
      if (bg != null) {
        sb.append("\u00A0#").append(name).append("\u00A0")
        sb.setSpan(BackgroundColorSpan(bg), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        sb.setSpan(ForegroundColorSpan(fg ?: contrastOn(bg)), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      } else {
        sb.append("#").append(name)
        if (fg != null && !isNeutral(fg)) sb.setSpan(ForegroundColorSpan(fg), start, sb.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      }
    }
    return sb.takeIf { it.isNotEmpty() }
  }

  /** Category icon on its tile, like the app; `circle` for the pick chips. */
  private fun categoryTile(context: Context, apiUrl: String?, category: Category?, sizePx: Int, deadline: Long, circle: Boolean = false): Bitmap {
    val (fg, bg) = tileColors(category)
    val iconName = category?.icon?.lowercase(Locale.US) ?: if (category == null) "circle-question-mark" else "folder"
    val icon = IconCache.icon(context, apiUrl, iconName, fg, (sizePx * 0.55f).toInt(), deadline)
    val letter = category?.name?.firstOrNull { it.isLetterOrDigit() }?.uppercase() ?: "?"
    return IconCache.tile(sizePx, bg, icon, letter, fg, circle = circle)
  }

  /**
   * (icon, tile) colours. In the app `color` is the icon (mostly white) and `bgColor` the
   * tile. Without bgColor a real colour gets a tint of itself; a white or black one,
   * which would vanish in light or dark mode, gets white on the default tile.
   */
  private fun tileColors(category: Category?): Pair<Int, Int> {
    val color = hex(category?.color)?.let { it or 0xFF000000.toInt() }
    val bg = hex(category?.bgColor)?.let { it or 0xFF000000.toInt() }
    return when {
      bg != null -> (color ?: contrastOn(bg)) to bg
      color != null && !isNeutral(color) -> color to withAlpha(color, 0x22)
      else -> WHITE to DEFAULT_CATEGORY
    }
  }

  private fun luminance(c: Int) = (0.299 * ((c shr 16) and 0xFF) + 0.587 * ((c shr 8) and 0xFF) + 0.114 * (c and 0xFF)) / 255

  /** Near-white or near-black: unreadable on one of the notification themes. */
  private fun isNeutral(c: Int) = luminance(c).let { it > 0.85 || it < 0.15 }

  private fun contrastOn(bg: Int) = if (luminance(bg) > 0.6) 0xFF000000.toInt() else WHITE

  // ---- actions -------------------------------------------------------------------

  private fun replyAction(context: Context, smsId: String, summary: JSONObject): NotificationCompat.Action {
    val input = RemoteInput.Builder(SmsActionReceiver.KEY_REPLY).setLabel("What was it? e.g. lunch with @Rony, split").build()
    // RemoteInput needs a mutable PendingIntent so the system can add the typed text.
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
    val pi = PendingIntent.getBroadcast(context, requestCode(smsId, 1), actionIntent(context, SmsActionReceiver.ACTION_REPLY, smsId, summary), flags)
    return NotificationCompat.Action.Builder(0, "Reply", pi)
      .addRemoteInput(input)
      .setAllowGeneratedReplies(false)
      .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
      .build()
  }

  private fun broadcastAction(context: Context, label: String, action: String, smsId: String, summary: JSONObject, code: Int): NotificationCompat.Action {
    val pi = PendingIntent.getBroadcast(
      context,
      requestCode(smsId, code),
      actionIntent(context, action, smsId, summary),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    return NotificationCompat.Action.Builder(0, label, pi).build()
  }

  private fun openAction(context: Context, uri: String) =
    NotificationCompat.Action.Builder(0, "Open", openIntent(context, uri)).build()

  private fun pickIntent(context: Context, smsId: String, summary: JSONObject, pick: JSONObject, index: Int): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      requestCode(smsId, 10 + index),
      actionIntent(context, SmsActionReceiver.ACTION_PICK, smsId, summary).putExtra(SmsActionReceiver.EXTRA_PICK, pick.toString()),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  private fun actionIntent(context: Context, action: String, smsId: String, summary: JSONObject) =
    Intent(context, SmsActionReceiver::class.java)
      .setAction(action)
      .putExtra(SmsActionReceiver.EXTRA_ID, smsId)
      .putExtra(SmsActionReceiver.EXTRA_SUMMARY, summary.toString())

  private fun requestCode(smsId: String, action: Int) = smsId.hashCode() * 31 + action

  fun openIntent(context: Context, uri: String): PendingIntent {
    val open = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    return PendingIntent.getActivity(context, uri.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun base(context: Context, title: String, text: String, uri: String = "pika://sms", channel: String = CHANNEL): NotificationCompat.Builder =
    NotificationCompat.Builder(context, channel)
      .setSmallIcon(smallIcon(context))
      .setContentTitle(title)
      .setContentText(text)
      .setContentIntent(openIntent(context, uri))
      .setAutoCancel(true)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)

  // expo-notifications generates `notification_icon` from app.config; fall back to the launcher icon.
  fun smallIcon(context: Context): Int {
    val id = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    return if (id != 0) id else context.applicationInfo.icon
  }

  fun canNotify(context: Context): Boolean =
    Build.VERSION.SDK_INT < 33 ||
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

  fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val nm = context.getSystemService(NotificationManager::class.java)
    if (nm.getNotificationChannel(OLD_CHANNEL) != null) nm.deleteNotificationChannel(OLD_CHANNEL)
    if (nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL, "Bank SMS", NotificationManager.IMPORTANCE_HIGH).apply {
          description = "New transactions read from bank and wallet SMS"
        },
      )
    }
  }

  // ---- summary parsing -----------------------------------------------------------

  private class Category(val id: String?, val name: String, val icon: String?, val color: String?, val bgColor: String?)

  private fun category(o: JSONObject?): Category? {
    if (o == null) return null
    val name = str(o, "name") ?: return null
    return Category(str(o, "id"), name, str(o, "icon"), str(o, "color"), str(o, "bgColor"))
  }

  /** New servers send the category object; the reply endpoint and old servers send its name. */
  private fun categoryOf(summary: JSONObject): Category? = when (val c = summary.opt("category")) {
    is JSONObject -> category(c)
    is String -> c.trim().takeIf { it.isNotEmpty() && it != "null" }?.let { Category(null, it, null, null, null) }
    else -> null
  }

  /** optString turns JSON null into "null"; this returns null for missing, null or blank. */
  private fun str(o: JSONObject, key: String): String? {
    if (!o.has(key) || o.isNull(key)) return null
    return o.optString(key).trim().takeIf { it.isNotEmpty() }
  }

  private fun amount(raw: String?, currency: String?): String {
    val symbol = currencySymbol(currency)
    val value = raw?.let { decimal(it) } ?: return symbol + (raw ?: "")
    // Same shape as the app's Intl.NumberFormat("en-US", currency): "₹1,250.00".
    return symbol + DecimalFormat("#,##0.00", DecimalFormatSymbols(Locale.US)).format(value.abs())
  }

  /** "Usually ~₹300 at this merchant" from the merchant's median, a whole number. */
  private fun usualText(raw: String?, currency: String?): String? {
    val value = raw?.let { decimal(it) } ?: return null
    return "Usually ~" + currencySymbol(currency) + DecimalFormat("#,##0", DecimalFormatSymbols(Locale.US)).format(value.abs()) + " at this merchant"
  }

  private fun decimal(raw: String): BigDecimal? = runCatching { BigDecimal(raw.replace(",", "")) }.getOrNull()

  private fun currencySymbol(code: String?): String {
    val c = code?.trim()?.uppercase(Locale.US)
    if (c.isNullOrEmpty() || c == "INR") return "₹"
    return when (c) {
      "USD" -> "$"
      "EUR" -> "€"
      "GBP" -> "£"
      "JPY" -> "¥"
      else -> runCatching { Currency.getInstance(c).getSymbol(Locale.US) }.getOrNull()
        ?.let { if (it.length > 1 && it.last().isLetter()) "$it " else it }
        ?: "$c "
    }
  }

  private fun whenText(context: Context, iso: String?): String? {
    val date = parseIso(iso) ?: return null
    val day = DateFormat.getDateInstance(DateFormat.MEDIUM).format(date)
    // Follows the phone's 12/24-hour setting.
    val time = android.text.format.DateFormat.getTimeFormat(context).format(date)
    return "$day · $time"
  }

  /** "2026-12-22T04:45:00.000Z" or with an offset; SimpleDateFormat's `Z` needs "+0000". */
  private fun parseIso(iso: String?): Date? {
    if (iso.isNullOrBlank()) return null
    val m = Regex("^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2})(\\.\\d+)?(Z|[+-]\\d{2}:?\\d{2})?$").find(iso.trim()) ?: return null
    val millis = (m.groupValues[2].drop(1) + "000").take(3)
    val zone = when (val z = m.groupValues[3]) {
      "", "Z" -> "+0000"
      else -> z.replace(":", "")
    }
    return runCatching {
      SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSZ", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
        .parse("${m.groupValues[1]}.$millis$zone")
    }.getOrNull()
  }

  /** "#rgb", "#rrggbb" or CSS "#rrggbbaa" (the app appends alpha that way). */
  private fun hex(value: String?): Int? {
    val h = value?.trim()?.removePrefix("#")?.lowercase() ?: return null
    if (h.isEmpty() || !h.all { it in '0'..'9' || it in 'a'..'f' }) return null
    return when (h.length) {
      3 -> (0xFF000000L or h.map { "$it$it" }.joinToString("").toLong(16)).toInt()
      6 -> (0xFF000000L or h.toLong(16)).toInt()
      8 -> ((h.substring(6).toLong(16) shl 24) or h.substring(0, 6).toLong(16)).toInt()
      else -> null
    }
  }

  private fun withAlpha(color: Int, alpha: Int) = (color and 0x00FFFFFF) or (alpha shl 24)
}
