package expo.modules.pikasms

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Looper
import android.os.SystemClock
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Category icons (GET /api/icons/:name.png, public) and person avatars for the rich SMS
 * notification, kept in cacheDir/pika-icons and reused forever. Downloads share the
 * caller's deadline so a slow network never holds a notification back by more than a
 * few seconds; callers draw a letter tile when this returns null.
 */
object IconCache {
  private const val DIR = "pika-icons"
  private const val MAX_TIMEOUT_MS = 3_000
  // Not worth opening a connection with less time than this left.
  private const val MIN_TIMEOUT_MS = 300L
  // A failed icon isn't retried for a while, so each SMS doesn't pay the timeout again.
  private const val FAIL_TTL_MS = 10 * 60_000L
  private const val MAX_BYTES = 4 * 1024 * 1024
  private val ICON_NAME = Regex("^[a-z0-9-]{1,64}$")
  private val HEX6 = Regex("^[0-9a-f]{6}$")
  private val failed = ConcurrentHashMap<String, Long>()
  private val pool = Executors.newCachedThreadPool { r -> Thread(r, "pika-icon").apply { isDaemon = true } }

  /** `deadline` is an SystemClock.elapsedRealtime() instant. */
  fun icon(context: Context, apiUrl: String?, name: String, color: Int, sizePx: Int, deadline: Long): Bitmap? {
    if (!ICON_NAME.matches(name)) return null
    val hex = (color and 0xFFFFFF).toString(16).padStart(6, '0')
    if (!HEX6.matches(hex)) return null
    // Round up so nearby densities share one file; the endpoint accepts 24..128.
    val size = ((sizePx + 15) / 16 * 16).coerceIn(24, 128)
    val file = File(dir(context), "icon-$name-$hex-$size.png")
    val url = apiUrl?.takeIf { it.isNotBlank() }?.let { "${it.trimEnd('/')}/api/icons/$name.png?color=$hex&size=$size" }
    return load(file, url, null, size, deadline)
  }

  fun avatar(context: Context, apiUrl: String?, token: String?, url: String, sizePx: Int, deadline: Long): Bitmap? {
    val abs = if (url.startsWith("/") && !apiUrl.isNullOrBlank()) apiUrl.trimEnd('/') + url else url
    if (!abs.startsWith("https://") && !abs.startsWith("http://")) return null
    // The session token only goes to our own server, never to a third-party avatar host.
    val auth = token?.takeIf { sameOrigin(abs, apiUrl) }
    val file = File(dir(context), "avatar-${sha1(abs)}-$sizePx.png")
    return load(file, abs, auth, sizePx, deadline)?.let { circle(it, sizePx) }
  }

  /**
   * A server-drawn picture for a push (signed URL, fetched without the session token).
   * Not cached: each URL is signed and expires. Null when it can't be had by `deadline`.
   */
  fun picture(url: String, shortSidePx: Int, deadline: Long): Bitmap? {
    if (!url.startsWith("https://") && !url.startsWith("http://")) return null
    if (Looper.myLooper() == Looper.getMainLooper()) return null
    val remaining = deadline - SystemClock.elapsedRealtime()
    if (remaining < MIN_TIMEOUT_MS) return null
    return download(url, null, remaining.coerceAtMost(10_000L).toInt(), shortSidePx)
  }

  /** Rounded tile (or circle) in `bg` with `icon` centred, or `letter` in `fg` when there's no icon. */
  fun tile(sizePx: Int, bg: Int, icon: Bitmap?, letter: String?, fg: Int, circle: Boolean = false): Bitmap {
    val size = sizePx.coerceAtLeast(8)
    val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    val rect = RectF(0f, 0f, size.toFloat(), size.toFloat())
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = bg }
    if (circle) canvas.drawOval(rect, paint) else canvas.drawRoundRect(rect, size * 0.28f, size * 0.28f, paint)
    if (icon != null) {
      val inner = size * 0.55f
      val left = (size - inner) / 2f
      canvas.drawBitmap(icon, null, RectF(left, left, left + inner, left + inner), Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
    } else if (!letter.isNullOrBlank()) {
      val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = fg
        textSize = size * (if (letter.length > 1) 0.36f else 0.44f)
        typeface = Typeface.DEFAULT_BOLD
        textAlign = Paint.Align.CENTER
      }
      val y = size / 2f - (text.descent() + text.ascent()) / 2f
      canvas.drawText(letter, size / 2f, y, text)
    }
    return out
  }

  fun initials(name: String): String =
    name.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.take(2)
      .mapNotNull { w -> w.firstOrNull { it.isLetterOrDigit() }?.uppercaseChar() }
      .joinToString("").ifEmpty { "?" }

  private fun load(file: File, url: String?, token: String?, sizePx: Int, deadline: Long): Bitmap? {
    readCached(file)?.let { return it }
    if (url == null) return null
    // Never touch the network on the main thread; a later notification will have it.
    if (Looper.myLooper() == Looper.getMainLooper()) return null
    val key = file.name
    val now = SystemClock.elapsedRealtime()
    failed[key]?.let { if (now - it < FAIL_TTL_MS) return null else failed.remove(key) }
    val remaining = deadline - now
    if (remaining < MIN_TIMEOUT_MS) return null
    val bitmap = download(url, token, remaining.coerceAtMost(MAX_TIMEOUT_MS.toLong()).toInt(), sizePx)
    if (bitmap == null) {
      failed[key] = SystemClock.elapsedRealtime()
      return null
    }
    save(file, bitmap)
    return bitmap
  }

  /**
   * `timeoutMs` is a hard limit on the whole download, DNS lookup included: connect and
   * read timeouts are each per step, so on their own they could add up to several times it.
   */
  private fun download(url: String, token: String?, timeoutMs: Int, sizePx: Int): Bitmap? {
    val conn = try {
      URL(url).openConnection() as HttpURLConnection
    } catch (e: Exception) {
      return null
    }
    val task = pool.submit(Callable { fetch(conn, token, timeoutMs, sizePx) })
    return try {
      task.get(timeoutMs.toLong(), TimeUnit.MILLISECONDS)
    } catch (e: Exception) {
      // Gives up; disconnect() makes a stuck read fail so the thread can end.
      task.cancel(true)
      null
    } finally {
      conn.disconnect()
    }
  }

  private fun fetch(conn: HttpURLConnection, token: String?, timeoutMs: Int, sizePx: Int): Bitmap? {
    return try {
      conn.connectTimeout = timeoutMs
      conn.readTimeout = timeoutMs
      // A redirect could carry the Authorization header somewhere else.
      conn.instanceFollowRedirects = token == null
      if (token != null) conn.setRequestProperty("Authorization", "JWT $token")
      conn.setRequestProperty("X-Pika-Client", "app")
      if (conn.responseCode != 200) return null
      val bytes = conn.inputStream.use { readLimited(it) } ?: return null
      decodeScaled(bytes, sizePx)
    } catch (e: Exception) {
      null
    }
  }

  private fun readLimited(input: InputStream): ByteArray? {
    val out = ByteArrayOutputStream()
    val buf = ByteArray(16 * 1024)
    while (true) {
      val n = input.read(buf)
      if (n < 0) break
      out.write(buf, 0, n)
      if (out.size() > MAX_BYTES) return null
    }
    return out.toByteArray()
  }

  /** Decodes at about `sizePx` on the shorter side; avatars can be full photos. */
  private fun decodeScaled(bytes: ByteArray, sizePx: Int): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= sizePx) sample *= 2
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
      ?: return null
    val shorter = minOf(decoded.width, decoded.height)
    if (shorter <= sizePx) return decoded
    val scale = sizePx.toFloat() / shorter
    val scaled = Bitmap.createScaledBitmap(
      decoded,
      (decoded.width * scale).toInt().coerceAtLeast(1),
      (decoded.height * scale).toInt().coerceAtLeast(1),
      true,
    )
    if (scaled !== decoded) decoded.recycle()
    return scaled
  }

  /** Centre-cropped circle of `sizePx`. */
  private fun circle(src: Bitmap, sizePx: Int): Bitmap {
    val out = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    val shorter = minOf(src.width, src.height).coerceAtLeast(1)
    val scale = sizePx.toFloat() / shorter
    val matrix = Matrix().apply {
      setScale(scale, scale)
      postTranslate((sizePx - src.width * scale) / 2f, (sizePx - src.height * scale) / 2f)
    }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
      shader = BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(matrix) }
    }
    Canvas(out).drawOval(RectF(0f, 0f, sizePx.toFloat(), sizePx.toFloat()), paint)
    return out
  }

  private fun readCached(file: File): Bitmap? {
    if (!file.isFile) return null
    val bitmap = runCatching { BitmapFactory.decodeFile(file.path) }.getOrNull()
    if (bitmap == null) file.delete()
    return bitmap
  }

  private fun save(file: File, bitmap: Bitmap) {
    runCatching {
      val tmp = File(file.parentFile, file.name + ".tmp")
      FileOutputStream(tmp).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
      if (!tmp.renameTo(file)) tmp.delete()
    }
  }

  private fun dir(context: Context): File = File(context.cacheDir, DIR).apply { mkdirs() }

  private fun sameOrigin(url: String, apiUrl: String?): Boolean {
    if (apiUrl.isNullOrBlank()) return false
    return runCatching {
      val a = URL(url)
      val b = URL(apiUrl)
      a.protocol == b.protocol && a.host.equals(b.host, ignoreCase = true) && a.port == b.port
    }.getOrDefault(false)
  }

  private fun sha1(s: String): String =
    MessageDigest.getInstance("SHA-1").digest(s.toByteArray()).joinToString("") { (it.toInt() and 0xFF).toString(16).padStart(2, '0') }
}
