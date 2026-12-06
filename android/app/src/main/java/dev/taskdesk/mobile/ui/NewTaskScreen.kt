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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.api.Folder
import dev.taskdesk.mobile.api.Place

/** New task: what to do, the folder (recent ones first, as on the iPhone) and where it runs. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NewTaskScreen(
    folders: List<Folder>,
    places: List<Place>,
    sending: Boolean,
    error: String?,
    onBack: () -> Unit,
    onStart: (prompt: String, cwd: String, place: String?) -> Unit,
) {
    val p = LocalPalette.current
    var prompt by rememberSaveable { mutableStateOf("") }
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
        Column(Modifier.padding(pad).padding(16.dp).fillMaxSize().imePadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedTextField(
                value = prompt,
                onValueChange = { prompt = it },
                label = { Text("What should the agent do?") },
                modifier = Modifier.fillMaxWidth().heightIn(min = 140.dp),
            )
            Picker("Folder", sorted.map { it.path to it.name.ifBlank { it.path } }, cwd) { cwd = it }
            if (places.isNotEmpty()) Picker("Runs on", places.map { it.id to it.name }, place ?: "") { place = it }
            if (error != null) Text(error, color = p.danger, style = MaterialTheme.typography.bodySmall)
            Button(onClick = { onStart(prompt, cwd, place) }, enabled = prompt.isNotBlank() && cwd.isNotBlank() && !sending, modifier = Modifier.fillMaxWidth()) {
                Text(if (sending) "Starting…" else "Start")
            }
        }
    }
}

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
