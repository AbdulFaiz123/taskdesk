package dev.taskdesk.mobile.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

/**
 * Not paired yet: ⇧I in Taskdesk on the computer shows a QR code; the camera app opens its taskdesk://pair link here.
 * Or paste the link.
 */
@Composable
fun PairScreen(onPair: (String) -> Boolean, onDemo: () -> Unit) {
    val p = LocalPalette.current
    val clip = LocalClipboardManager.current
    val context = LocalContext.current
    var link by remember { mutableStateOf("") }
    var bad by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text("Pair with Taskdesk", style = MaterialTheme.typography.headlineSmall, color = p.ink)
        Text(
            "On your computer, open Taskdesk and press ⇧I (or ⌘K › Pair the phone app). Scan the QR code with the camera: " +
                "the link opens this app. Tailscale must be on, on this phone too.",
            color = p.inkMuted,
        )
        OutlinedTextField(
            value = link,
            onValueChange = { link = it; bad = false },
            label = { Text("Or paste the pairing link") },
            isError = bad,
            supportingText = { if (bad) Text("Not a pairing link of a Taskdesk on your tailnet.") },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
        )
        Button(onClick = {
            val text = link.ifBlank { clip.getText()?.text.orEmpty() }
            bad = !onPair(text)
            if (!bad) link = ""
        }) { Text(if (link.isBlank()) "Paste and pair" else "Pair") }
        Text(
            "No Taskdesk yet? Try the app with sample tasks first. Nothing leaves this phone.",
            color = p.inkMuted,
            modifier = Modifier.padding(top = 8.dp),
        )
        OutlinedButton(onClick = onDemo) { Text("Try the demo") }
        TextButton(onClick = { openPrivacy(context) }) { Text("Privacy policy") }
    }
}
