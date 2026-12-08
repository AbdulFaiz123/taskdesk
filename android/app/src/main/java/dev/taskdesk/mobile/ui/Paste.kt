package dev.taskdesk.mobile.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import java.io.File

/**
 * Images and files pasted into the reply box (the keyboard's image insert, the clipboard): each is copied at once into the
 * app's cache (`cache/paste`, served by the FileProvider), since the permission on the pasted address ends with the paste.
 * They then go along like picked files.
 */
object Paste {
    /** Every item of a clip that is a file (has an address), copied; text items are left to the field. */
    fun files(ctx: Context, clip: ClipData?): List<Uri> {
        clip ?: return emptyList()
        return (0 until clip.itemCount).mapNotNull { i -> clip.getItemAt(i).uri?.let { copy(ctx, it) } }
    }

    /** The clipboard holds a file (an image, a PDF, …), told by its description only (reading the clip shows a notice). */
    fun clipboardHasFile(ctx: Context): Boolean {
        val d = (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager)?.primaryClipDescription ?: return false
        return (0 until d.mimeTypeCount).any { i -> isFileType(d.getMimeType(i)) }
    }

    fun fromClipboard(ctx: Context): List<Uri> =
        files(ctx, (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager)?.primaryClip)

    /** A clip's type that is a file rather than text. Pure, tested. */
    fun isFileType(mime: String): Boolean = !mime.startsWith("text/")

    private fun copy(ctx: Context, src: Uri): Uri? = runCatching {
        val dir = File(ctx.cacheDir, "paste").apply { mkdirs() }
        val type = ctx.contentResolver.getType(src)
        val ext = type?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) } ?: "bin"
        val name = displayName(ctx, src).substringBeforeLast('.').filter { it.isLetterOrDigit() || it in "-_" }.take(40).ifBlank { "pasted" }
        val f = File(dir, "$name-${System.currentTimeMillis()}.$ext")
        ctx.contentResolver.openInputStream(src)?.use { inp -> f.outputStream().use { inp.copyTo(it) } } ?: return null
        FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
    }.getOrNull()
}
