package dev.taskdesk.mobile

import android.app.Activity
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.view.WindowManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import kotlin.coroutines.resume

/** The screenshot of a bug report: the window as it is before the sheet opens, as a JPEG within the server's limits. */
object Screenshot {
    /** The window's pixels (PixelCopy: also what the GPU draws). Null on a protected page (FLAG_SECURE) or a failure. */
    suspend fun capture(activity: Activity): Bitmap? {
        val window = activity.window ?: return null
        if (window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE != 0) return null
        val view = window.decorView
        if (view.width <= 0 || view.height <= 0) return null
        val bmp = runCatching { Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888) }.getOrNull() ?: return null
        val ok = suspendCancellableCoroutine { c ->
            runCatching {
                PixelCopy.request(window, bmp, { r -> if (c.isActive) c.resume(r == PixelCopy.SUCCESS) }, Handler(Looper.getMainLooper()))
            }.onFailure { if (c.isActive) c.resume(false) }
        }
        return if (ok) bmp else { bmp.recycle(); null }
    }

    /** JPEG, the longest side at most 2000 px, under 1.5 MB (lower quality first, then smaller). */
    suspend fun jpeg(bmp: Bitmap): ByteArray? = withContext(Dispatchers.Default) {
        var (w, h) = BugReports.fit(bmp.width, bmp.height)
        var scaled = if (w == bmp.width && h == bmp.height) bmp else Bitmap.createScaledBitmap(bmp, w, h, true)
        var result: ByteArray? = null
        while (result == null && maxOf(w, h) >= 400) {
            for (q in intArrayOf(85, 70, 55, 40)) {
                val out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.JPEG, q, out)
                if (out.size() < BugReports.SHOT_BYTES) { result = out.toByteArray(); break }
            }
            if (result == null) {
                w = w * 3 / 4; h = h * 3 / 4
                val next = Bitmap.createScaledBitmap(scaled, w, h, true)
                if (scaled !== bmp) scaled.recycle()
                scaled = next
            }
        }
        if (scaled !== bmp) scaled.recycle()
        result
    }
}
