package dev.taskdesk.mobile.ui

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.Segment
import dev.taskdesk.mobile.View
import dev.taskdesk.mobile.ViewRule
import dev.taskdesk.mobile.api.TaskItem

/** What a segment lists, newest on top; Active has Needs you first, then Working (the iPhone's order). */
fun listFor(tasks: List<TaskItem>, segment: Segment, now: Double = System.currentTimeMillis().toDouble()): List<Pair<View, TaskItem>> =
    tasks.map { ViewRule.viewOf(it, now) to it }
        .filter { (v, _) -> Segment.of(v) == segment }
        .sortedWith(compareBy<Pair<View, TaskItem>> { if (it.first == View.INPUT) 0 else 1 }
            .thenByDescending { if (segment == Segment.ARCHIVE) it.second.archivedTime else it.second.listTime })

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TaskListScreen(
    tasks: List<TaskItem>,
    loaded: Boolean,
    error: String?,
    segment: Segment,
    onSegment: (Segment) -> Unit,
    onOpen: (String) -> Unit,
    onUnpair: () -> Unit,
    onNew: () -> Unit,
) {
    val p = LocalPalette.current
    var menu by remember { mutableStateOf(false) }
    val context = androidx.compose.ui.platform.LocalContext.current
    Scaffold(
        containerColor = p.bg,
        floatingActionButton = {
            androidx.compose.material3.FloatingActionButton(onClick = onNew) { Icon(Icons.Filled.Add, "New task") }
        },
        topBar = {
            TopAppBar(
                title = { Text("Tasks", fontWeight = FontWeight.SemiBold) },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
                actions = {
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Filled.MoreVert, "More") }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(text = { Text("Unpair this phone") }, onClick = { menu = false; onUnpair() })
                            DropdownMenuItem(text = { Text("Privacy policy") }, onClick = { menu = false; openPrivacy(context) })
                        }
                    }
                },
            )
        },
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize()) {
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                Segment.entries.forEachIndexed { i, s ->
                    val count = if (s == Segment.ACTIVE) tasks.count { ViewRule.viewOf(it) == View.INPUT } else 0
                    SegmentedButton(
                        selected = segment == s,
                        onClick = { onSegment(s) },
                        shape = SegmentedButtonDefaults.itemShape(i, Segment.entries.size),
                        icon = {},
                    ) { Text(if (count > 0) "${s.label} $count" else s.label, maxLines = 1) }
                }
            }
            if (error != null) Text(error, color = p.danger, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            val rows = listFor(tasks, segment)
            if (loaded && rows.isEmpty()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text(
                        when (segment) {
                            Segment.ACTIVE -> "Nothing needs you."
                            Segment.LATER -> "No reminders."
                            Segment.ARCHIVE -> "Nothing archived."
                            Segment.FLOWS -> "No workflows."
                        },
                        color = p.inkFaint,
                    )
                }
            } else {
                LazyColumn(Modifier.fillMaxSize()) {
                    items(rows, key = { it.second.id }) { (v, t) ->
                        TaskRow(t, v, onClick = { onOpen(t.id) })
                        HorizontalDivider(color = p.line, modifier = Modifier.padding(start = 16.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun TaskRow(t: TaskItem, v: View, onClick: () -> Unit) {
    val p = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        // A dot: green while the agent works, ink when it needs you.
        Box(
            Modifier.padding(top = 7.dp).size(8.dp).background(
                when (v) { View.WORKING -> p.live; View.INPUT -> p.ink; else -> p.surfaceStrong }, CircleShape,
            ),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(t.title.ifBlank { "New task" }, fontWeight = FontWeight.Medium, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text(DateUtils.getRelativeTimeSpanString(t.listTime.toLong()).toString(), style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
            }
            val line = when {
                v == View.WORKING -> t.now?.text?.let { "Now: $it" } ?: "Working"
                v == View.INPUT -> t.preview ?: t.pendingLabel
                else -> null
            }
            if (line != null) Text(line, style = MaterialTheme.typography.bodyMedium, color = p.inkMuted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                if (v == View.INPUT && t.pendingLabel != null) {
                    Text(
                        t.pendingLabel!!,
                        style = MaterialTheme.typography.labelSmall,
                        color = if (t.pending == "error" || t.pending == "limit") p.danger else p.ink,
                        modifier = Modifier.background(p.surfaceStrong, RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 1.dp),
                    )
                }
                Text(t.folderName, style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
            }
        }
    }
}
