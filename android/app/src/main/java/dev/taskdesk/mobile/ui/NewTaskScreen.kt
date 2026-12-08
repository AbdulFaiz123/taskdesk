package dev.taskdesk.mobile.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.collectAsState
import androidx.compose.foundation.background
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import android.net.Uri
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import dev.taskdesk.mobile.Store
import dev.taskdesk.mobile.api.Folder
import dev.taskdesk.mobile.api.Model
import dev.taskdesk.mobile.api.Place

/** New task: what to do, the folder (recent ones first, as on the iPhone) and where it runs. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NewTaskScreen(
    folders: List<Folder>,
    places: List<Place>,
    models: List<Model>,
    providerNames: Map<String, String>,
    sending: Boolean,
    error: String?,
    offline: Boolean,
    voiceOn: Boolean,
    shared: Store.Shared?,
    onBack: () -> Unit,
    onDictate: (ByteArray, (String) -> Unit) -> Unit,
    onStart: (NewTask) -> Unit,
    /** A voice task that went out after a retry here: open it. */
    onOpenTask: (String) -> Unit = {},
) {
    val p = LocalPalette.current
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val outbox by dev.taskdesk.mobile.VoiceOutbox.items.collectAsState()
    val unsentTasks = outbox.filter { it.newTask != null && !it.sent && it.failed != null }
    var prompt by rememberSaveable { mutableStateOf(shared?.text.orEmpty()) }
    var files by remember { mutableStateOf(shared?.uris.orEmpty()) }
    // "" = the default model, "auto" = Automatic, else "<provider>\u0000<model>".
    var model by rememberSaveable { mutableStateOf("") }
    val rec = rememberRecording()
    var cwd by rememberSaveable { mutableStateOf("") }
    var place by rememberSaveable { mutableStateOf<String?>(null) }
    val sorted = folders.sortedWith(compareBy<Folder> { if (it.recent) 0 else 1 }.thenBy { it.name.lowercase() })
    LaunchedEffect(sorted) { if (cwd.isEmpty()) sorted.firstOrNull()?.let { cwd = it.path } }
    LaunchedEffect(places) { if (place == null) place = (places.firstOrNull { it.default } ?: places.firstOrNull())?.id }
    Scaffold(
        containerColor = p.bg,
        topBar = {
            TopAppBar(
                title = { Text("New task", fontWeight = FontWeight.SemiBold) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
            )
        },
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().imePadding().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            // Voice tasks that did not start (VoiceOutbox.kt): the recording is kept here with Send and Delete.
            unsentTasks.forEach { o ->
                val secs = o.seconds.toInt()
                Row(Modifier.fillMaxWidth().background(p.surface, androidx.compose.foundation.shape.RoundedCornerShape(12.dp)).padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
                        Text("Voice task · ${secs / 60}:${"%02d".format(secs % 60)}", color = p.ink)
                        Text("Not sent: ${o.failed}", style = MaterialTheme.typography.labelSmall, color = p.danger, maxLines = 2)
                    }
                    androidx.compose.material3.TextButton(onClick = { dev.taskdesk.mobile.VoiceOutbox.retry(ctx, o.id) { err -> if (err == null) onOpenTask(o.taskId) } }, enabled = !offline) { Text("Send") }
                    androidx.compose.material3.TextButton(onClick = { dev.taskdesk.mobile.VoiceOutbox.discard(o.id) }) { Text("Delete") }
                }
            }
            val r = rec.recorder
            if (r != null) {
                RecordingBar(r, rec.level, onCancel = rec::done,
                    onText = { wav -> rec.done(); onDictate(wav) { t -> if (t.isNotBlank()) prompt = if (prompt.isBlank()) t else prompt.trimEnd() + " " + t } },
                    onSend = { wav -> rec.done(); onStart(NewTask(prompt, cwd, place, model, files, wav)) }, live = rec.live)
            } else {
                OutlinedTextField(
                    value = prompt,
                    onValueChange = { prompt = it },
                    label = { Text("What should the agent do?") },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 140.dp),
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AttachButton(files, { files = it }, enabled = !offline)
                    if (voiceOn) MicButton(!offline && !sending, false, rec::start)
                }
                FileChips(files) { files = it }
            }
            Picker("Folder", sorted.map { it.path to it.name.ifBlank { it.path } }, cwd) { cwd = it }
            if (places.isNotEmpty()) Picker("Runs on", places.map { it.id to it.name }, place ?: "") { place = it }
            Picker("Model", modelChoices(models, providerNames), model) { model = it }
            if (offline) Text("Offline · view only", color = p.inkFaint, style = MaterialTheme.typography.bodySmall)
            if (error != null) Text(error, color = p.danger, style = MaterialTheme.typography.bodySmall)
            Button(onClick = { onStart(NewTask(prompt, cwd, place, model, files, null)) }, enabled = (prompt.isNotBlank() || files.isNotEmpty()) && cwd.isNotBlank() && !sending && !offline, modifier = Modifier.fillMaxWidth()) {
                Text(if (sending) "Starting…" else "Start")
            }
        }
    }
}

/** What New task starts: `model` as picked in `modelChoices` ("" default, "auto", or provider + NUL + model). */
data class NewTask(val prompt: String, val cwd: String, val place: String?, val model: String, val files: List<Uri>, val voice: ByteArray?) {
    val provider: String? get() = when (model) { "" -> null; "auto" -> "auto"; else -> model.substringBefore('\u0000') }
    val modelId: String? get() = when (model) { "" -> null; "auto" -> "auto"; else -> model.substringAfter('\u0000') }
}

/** The model picker's rows: the default, Automatic, then every model as "Provider · Model". */
fun modelChoices(models: List<Model>, names: Map<String, String> = emptyMap()): List<Pair<String, String>> =
    listOf("" to "Default", "auto" to "Automatic") + models.map { (it.provider + "\u0000" + it.id) to "${names[it.provider] ?: it.provider} · ${it.label.ifBlank { it.id }}" }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Picker(label: String, items: List<Pair<String, String>>, value: String, onPick: (String) -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = open, onExpandedChange = { open = it }) {
        OutlinedTextField(
            value = items.firstOrNull { it.first == value }?.second ?: value,
            onValueChange = {},
            readOnly = true,
            label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
            modifier = Modifier.fillMaxWidth().menuAnchor(MenuAnchorType.PrimaryNotEditable),
        )
        ExposedDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            items.forEach { (id, name) -> DropdownMenuItem(text = { Text(name) }, onClick = { onPick(id); open = false }) }
        }
    }
}
