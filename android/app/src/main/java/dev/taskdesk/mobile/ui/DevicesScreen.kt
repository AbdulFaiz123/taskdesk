package dev.taskdesk.mobile.ui

import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.api.MeshDevice
import dev.taskdesk.mobile.api.MeshPage
import dev.taskdesk.mobile.api.Place
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Settings › Devices and places (the iPhone's DevicesView): the person's devices on the server's own Taskdesk network
 * (server/mesh.ts, docs/mesh.md), a one-time code to add one, removing one; and the places where tasks run (read only:
 * adding an SSH place, removing one and the default stay on the web). A computer's code is text to paste into the
 * desktop app, a phone's is a QR code the other phone's app scans. Only the person makes a code (agents get 403).
 */
@Composable
fun DevicesScreen(api: Api, onBack: () -> Unit) {
    val p = LocalPalette.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    val ctx = LocalContext.current
    var mesh by remember { mutableStateOf<MeshPage?>(null) }
    var places by remember { mutableStateOf<List<Place>?>(null) }
    var join by remember { mutableStateOf<Join?>(null) }
    var removing by remember { mutableStateOf<MeshDevice?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }

    suspend fun loadMesh() { runCatching { api.mesh() }.onSuccess { mesh = it; error = null }.onFailure { error = it.message } }
    LaunchedEffect(Unit) {
        launch { loadMesh() }
        launch { runCatching { api.places() }.onSuccess { places = it } }
    }
    // A new device shows up here once it joined.
    LaunchedEffect(join) { while (join != null) { delay(4000); loadMesh() } }

    fun add(kind: String) = scope.launch {
        busy = true
        runCatching { api.meshJoin(kind) }
            .onSuccess { join = Join(kind, it.code, runCatching { Instant.parse(it.expires) }.getOrNull()); copied = false; error = null }
            .onFailure { error = it.message }
        busy = false
    }

    Page("Devices and places", onBack) {
        error?.let { e -> item { Text(e, color = p.danger, modifier = Modifier.padding(16.dp)) } }
        join?.let { j ->
            item { Head(if (j.kind == "phone") "Scan it with the other phone's Taskdesk app" else "Paste it into the desktop app on the computer") }
            item {
                Panel {
                    if (j.kind == "phone") {
                        val qr = remember(j.code) { qrBitmap(j.code) }
                        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                            Image(qr.asImageBitmap(), "Join code for the Taskdesk network", Modifier.size(240.dp), filterQuality = FilterQuality.None)
                        }
                    } else {
                        Text(j.code, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall, maxLines = 4)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = { clipboard.setText(AnnotatedString(j.code)); copied = true }, modifier = Modifier.weight(1f)) { Text(if (copied) "Copied" else "Copy the code") }
                            OutlinedButton(onClick = {
                                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, j.code)
                                ctx.startActivity(Intent.createChooser(send, "Send it to the computer"))
                            }) { Text("Send") }
                        }
                    }
                    TextButton(onClick = { join = null; copied = false }) { Text("Done") }
                }
            }
            item {
                val until = j.expires?.let { ", until " + DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault()).format(it) } ?: ""
                Foot("Valid once$until. Keep it private: whoever uses it acts as you." + if (j.kind == "phone") "" else " On the computer: the desktop app's start page, or its menu File › Change Server…")
            }
        }

        item { Head("My devices") }
        val m = mesh
        when {
            m == null -> item { CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp), strokeWidth = 2.dp) }
            !m.on -> item { Foot("The Taskdesk network is off on this server. Devices reach it through Tailscale.") }
            else -> {
                if (m.devices.isEmpty()) item { Foot("No device yet. Add your computer or a phone.") }
                m.devices.forEach { d ->
                    item(key = "d-" + d.id) {
                        Panel {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(d.name, color = p.ink)
                                    d.ip?.let { Text(it, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.labelSmall, color = p.inkFaint) }
                                }
                                Text(stateOf(d), style = MaterialTheme.typography.labelSmall, color = if (d.online) p.live else p.inkFaint)
                                TextButton(onClick = { removing = d }) { Text("Remove", color = p.danger) }
                            }
                        }
                    }
                }
                item {
                    Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { add("desktop") }, enabled = !busy, modifier = Modifier.weight(1f)) { Text("Add a computer") }
                        OutlinedButton(onClick = { add("phone") }, enabled = !busy, modifier = Modifier.weight(1f)) { Text("Add a phone") }
                    }
                }
                item { Foot("Your devices on this server's own network. Each one reaches only this server, never another person's devices.") }
            }
        }

        item { Head("Places") }
        val list = places
        if (list == null) item { CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp), strokeWidth = 2.dp) }
        else {
            list.filter { !it.isAuto }.forEach { pl ->
                item(key = "p-" + pl.id) {
                    Panel {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(pl.name + if (pl.default) " · Default" else "", color = p.ink)
                                pl.subtitle.takeIf { it.isNotEmpty() }?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = if (pl.status?.ok == false) p.danger else p.inkFaint) }
                            }
                            pl.tasks?.takeIf { it > 0 }?.let { n -> Text(if (n == 1) "1 task" else "$n tasks", style = MaterialTheme.typography.labelSmall, color = p.inkFaint) }
                        }
                    }
                }
            }
            if (list.any { it.isAuto && it.default }) item { Foot("New tasks: Auto (Taskdesk picks per task).") }
        }
        item { Foot("Where agents run. Add another machine over SSH, remove one or change the default in Settings › Places on the web.") }
    }

    removing?.let { d ->
        AlertDialog(
            onDismissRequest = { removing = null },
            title = { Text("Remove ${d.name}?") },
            text = { Text("It can no longer reach this server until you add it again.") },
            confirmButton = {
                TextButton(onClick = {
                    removing = null
                    scope.launch { runCatching { api.meshRemove(d.id) }.onSuccess { loadMesh() }.onFailure { error = it.message } }
                }) { Text("Remove", color = p.danger) }
            },
            dismissButton = { TextButton(onClick = { removing = null }) { Text("Cancel") } },
        )
    }
}

private data class Join(val kind: String, val code: String, val expires: Instant?)

private fun stateOf(d: MeshDevice): String {
    if (d.online) return "Online"
    val at = d.lastSeen?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return "Offline"
    val ago = Duration.between(at, Instant.now())
    return when {
        ago.toMinutes() < 60 -> "Seen ${ago.toMinutes().coerceAtLeast(1)} min ago"
        ago.toHours() < 24 -> "Seen ${ago.toHours()} h ago"
        else -> "Seen ${ago.toDays()} d ago"
    }
}

private fun qrBitmap(text: String): Bitmap {
    val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 2))
    val scale = 8
    val bmp = Bitmap.createBitmap(m.width * scale, m.height * scale, Bitmap.Config.ARGB_8888)
    for (y in 0 until m.height) for (x in 0 until m.width) {
        val c = if (m.get(x, y)) android.graphics.Color.BLACK else android.graphics.Color.WHITE
        for (dy in 0 until scale) for (dx in 0 until scale) bmp.setPixel(x * scale + dx, y * scale + dy, c)
    }
    return bmp
}
