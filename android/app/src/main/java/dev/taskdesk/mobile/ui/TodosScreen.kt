package dev.taskdesk.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.TodoRules
import dev.taskdesk.mobile.api.TodoGroup
import java.time.Instant
import java.time.ZoneOffset

/** What the To-dos page does. `save`: null id = a new to-do. */
class TodoActions(
    val save: (id: String?, text: String, notes: String?, group: String?, due: String?) -> Unit,
    val tick: (TodoRules.Entry) -> Unit,
    val delete: (String) -> Unit,
    val openTask: (String) -> Unit,
    /** "Let an agent do it": a new task does the to-do (`note`: the person's own text along with it) and opens. */
    val handOff: (TodoRules.Entry, String?) -> Unit = { _, _ -> },
)

/** The to-do list (docs/todos.md): own to-dos and the open to-dos of done cards by due date, group chips to filter. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TodosScreen(
    entries: List<TodoRules.Entry>,
    groups: List<TodoGroup>,
    offline: Boolean,
    error: String?,
    actions: TodoActions,
    /** The status of the task an agent does a to-do in (null: not in the list), for "Agent on it" / "Agent finished". */
    agentStatus: (String) -> String? = { null },
    /** The row being handed to an agent right now (its key). */
    handing: String? = null,
) {
    val p = LocalPalette.current
    var filter by remember { mutableStateOf<String?>(null) }
    var editing by remember { mutableStateOf<TodoRules.Entry?>(null) }
    var adding by remember { mutableStateOf(false) }
    Scaffold(
        containerColor = p.bg,
        topBar = { TopAppBar(title = { Text("To-dos", fontWeight = FontWeight.SemiBold) }, colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg)) },
        floatingActionButton = { if (!offline) FloatingActionButton(onClick = { adding = true }, containerColor = p.ink, contentColor = p.onInk) { Icon(Icons.Filled.Add, "New to-do") } },
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize()) {
            if (groups.isNotEmpty()) {
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = filter == null, onClick = { filter = null }, label = { Text("All") })
                    groups.forEach { g -> FilterChip(selected = filter == g.id, onClick = { filter = if (filter == g.id) null else g.id }, label = { Text(g.name) }) }
                }
            }
            if (offline) Text("Offline · view only", color = p.inkFaint, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            if (error != null) Text(error, color = p.danger, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            val shown = entries.filter { filter == null || it.group == filter }
            if (shown.isEmpty()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text("Nothing to do.", color = p.inkFaint) }
                return@Column
            }
            val byBucket = shown.groupBy { TodoRules.bucket(it.due) }
            LazyColumn(Modifier.fillMaxSize()) {
                TodoRules.BUCKETS.forEach { b ->
                    val rows = byBucket[b] ?: return@forEach
                    item(key = "h-$b") {
                        Text(b, style = MaterialTheme.typography.labelMedium, color = if (b == "Overdue") p.danger else p.inkFaint, modifier = Modifier.padding(start = 16.dp, top = 16.dp, bottom = 4.dp))
                    }
                    items(rows, key = { it.key }) { e ->
                        val agent = e.agentTask?.takeIf { agentStatus(it) != null }
                        TodoRow(
                            e, groups.firstOrNull { it.id == e.group }, enabled = !offline, onTick = { actions.tick(e) },
                            agentLine = agent?.let { if (agentStatus(it) == "archived") "Agent finished" else "Agent on it" },
                            onAgent = when {
                                agent != null -> ({ actions.openTask(agent) })
                                offline || handing != null -> null
                                else -> ({ actions.handOff(e, null) })
                            },
                            agentIsOpen = agent != null,
                        ) {
                            if (e.ownId != null) editing = e else e.taskId?.let(actions.openTask)
                        }
                        HorizontalDivider(color = p.line, modifier = Modifier.padding(start = 52.dp))
                    }
                }
            }
        }
    }
    if (adding) TodoEditor(null, groups, onDismiss = { adding = false }, onDelete = null) { t, n, g, d -> adding = false; actions.save(null, t, n, g, d) }
    editing?.let { e ->
        val agent = e.agentTask?.takeIf { agentStatus(it) != null }
        TodoEditor(
            e, groups, onDismiss = { editing = null }, onDelete = { editing = null; e.ownId?.let(actions.delete) },
            onAgent = when {
                agent != null -> ({ _ -> editing = null; actions.openTask(agent) })
                offline || handing != null -> null
                else -> ({ note -> editing = null; actions.handOff(e, note) })
            },
            agentIsOpen = agent != null,
        ) { t, n, g, d ->
            editing = null; actions.save(e.ownId, t, n, g, d)
        }
    }
}

@Composable
private fun TodoRow(e: TodoRules.Entry, group: TodoGroup?, enabled: Boolean, onTick: () -> Unit, agentLine: String?, onAgent: (() -> Unit)?, agentIsOpen: Boolean, onClick: () -> Unit) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.Top) {
        Box(
            Modifier.padding(top = 2.dp).size(22.dp).border(1.5.dp, p.inkFaint, CircleShape).clickable(enabled = enabled, onClick = onTick),
        )
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(e.text, color = p.ink, maxLines = 3, overflow = TextOverflow.Ellipsis)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                e.due?.let { d ->
                    val (text, tone) = TodoRules.label(d)
                    Text(text, style = MaterialTheme.typography.labelSmall, color = toneColor(tone))
                }
                group?.let { g ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(7.dp).background(groupColor(g.color, p.inkFaint), CircleShape))
                        Text(g.name, style = MaterialTheme.typography.labelSmall, color = p.inkFaint, modifier = Modifier.padding(start = 4.dp))
                    }
                }
                agentLine?.let { Text(it, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Medium, color = p.inkMuted) }
                if (e.ownId == null && e.taskTitle != null) Text(e.taskTitle, style = MaterialTheme.typography.labelSmall, color = p.inkFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (onAgent != null || !agentIsOpen) {
            IconButton(onClick = { onAgent?.invoke() }, enabled = onAgent != null, modifier = Modifier.size(36.dp)) {
                if (agentIsOpen) Icon(Icons.AutoMirrored.Filled.ArrowForward, "Open the agent's task", tint = p.inkMuted, modifier = Modifier.size(20.dp))
                else Icon(Icons.Filled.PlayArrow, "Let an agent do it", tint = p.inkMuted, modifier = Modifier.size(20.dp))
            }
        }
    }
}

@Composable
internal fun toneColor(t: TodoRules.Tone): Color {
    val p = LocalPalette.current
    return when (t) {
        TodoRules.Tone.OVERDUE -> p.danger
        TodoRules.Tone.TODAY -> if (p.bg.luminance() < 0.5f) Color(0xFFF59E0B) else Color(0xFFB45309)
        TodoRules.Tone.SOON -> p.inkMuted
        TodoRules.Tone.LATER -> p.inkFaint
    }
}

private fun Color.luminance(): Float = 0.2126f * red + 0.7152f * green + 0.0722f * blue

/** A group's color (`#rrggbb` from the server), else the faint ink. */
fun groupColor(hex: String, fallback: Color): Color =
    runCatching { Color(android.graphics.Color.parseColor(if (hex.startsWith("#")) hex else "#$hex")) }.getOrDefault(fallback)

/** New or edit: text, notes, group and due day. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TodoEditor(
    e: TodoRules.Entry?,
    groups: List<TodoGroup>,
    onDismiss: () -> Unit,
    onDelete: (() -> Unit)?,
    /** "Let an agent do it" (changed notes go along), or open the agent's task when `agentIsOpen`; null hides it. */
    onAgent: ((note: String?) -> Unit)? = null,
    agentIsOpen: Boolean = false,
    onSave: (text: String, notes: String?, group: String?, due: String?) -> Unit,
) {
    val p = LocalPalette.current
    var text by remember { mutableStateOf(e?.text.orEmpty()) }
    var notes by remember { mutableStateOf(e?.notes.orEmpty()) }
    var group by remember { mutableStateOf(e?.group) }
    var due by remember { mutableStateOf(e?.due) }
    var picking by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (e == null) "New to-do" else "To-do") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(value = text, onValueChange = { text = it }, label = { Text("To-do") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text("Notes") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { picking = true }) { Text(due?.let { "Due: " + TodoRules.label(it).first } ?: "Add a due day") }
                    if (due != null) TextButton(onClick = { due = null }) { Text("Clear", color = p.inkFaint) }
                }
                if (groups.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    groups.forEach { g ->
                        FilterChip(selected = group == g.id, onClick = { group = if (group == g.id) null else g.id }, label = { Text(g.name) },
                            leadingIcon = if (group == g.id) ({ Icon(Icons.Filled.Check, null, Modifier.size(16.dp)) }) else null)
                    }
                }
                if (onAgent != null) {
                    TextButton(onClick = { onAgent(notes.takeIf { !agentIsOpen && it.trim() != e?.notes.orEmpty().trim() && it.isNotBlank() }) }) {
                        if (!agentIsOpen) Icon(Icons.Filled.PlayArrow, null, Modifier.size(18.dp).padding(end = 4.dp))
                        Text(if (agentIsOpen) "Open the agent's task" else "Let an agent do it")
                    }
                }
                if (onDelete != null) TextButton(onClick = onDelete) { Text("Delete", color = p.danger) }
            }
        },
        confirmButton = { TextButton(enabled = text.isNotBlank(), onClick = { onSave(text, notes.ifBlank { null }, group, due) }) { Text("Save") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
    if (picking) {
        val start = due?.let(TodoRules::date)?.toLocalDate()?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli()
        val state = rememberDatePickerState(initialSelectedDateMillis = start)
        DatePickerDialog(
            onDismissRequest = { picking = false },
            confirmButton = {
                TextButton(onClick = {
                    picking = false
                    state.selectedDateMillis?.let { ms ->
                        val day = Instant.ofEpochMilli(ms).atZone(ZoneOffset.UTC).toLocalDate()
                        // Keep a time the to-do already had.
                        val time = due?.takeIf(TodoRules::hasTime)?.substringAfter('T')
                        due = TodoRules.dayString(day) + (time?.let { "T$it" } ?: "")
                    }
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { picking = false }) { Text("Cancel") } },
        ) { DatePicker(state) }
    }
}
