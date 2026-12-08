package dev.taskdesk.mobile.ui

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.border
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
import dev.taskdesk.mobile.Priority
import dev.taskdesk.mobile.RemindTimes
import dev.taskdesk.mobile.Segment
import dev.taskdesk.mobile.TeamRule
import dev.taskdesk.mobile.View
import dev.taskdesk.mobile.ViewRule
import dev.taskdesk.mobile.Viewer
import dev.taskdesk.mobile.Who
import dev.taskdesk.mobile.api.BotStats
import dev.taskdesk.mobile.api.TaskItem

/** What a segment lists, newest on top; Active has Needs you first, then Working (the iPhone's order). Priority tasks
 *  are pinned above the rest, in the same order among themselves (Priority.first). */
fun listFor(tasks: List<TaskItem>, segment: Segment, now: Double = System.currentTimeMillis().toDouble(), workingChip: Boolean = false): List<Pair<View, TaskItem>> =
    tasks.map { ViewRule.viewOf(it, now) to it }
        // A Bot idle between wake-ups shows only in the Bots section (docs/bots.md), not in Flows.
        .filter { (v, t) -> Segment.of(v, workingChip) == segment && !(v == View.WORKFLOWS && t.isBot) }
        .sortedWith(compareBy<Pair<View, TaskItem>> { if (it.first == View.INPUT) 0 else 1 }
            .thenByDescending { if (segment == Segment.ARCHIVE) it.second.archivedTime else it.second.listTime })
        .let { Priority.first(it, { p -> p.second }, now) }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TaskListScreen(
    tasks: List<TaskItem>,
    loaded: Boolean,
    error: String?,
    segment: Segment,
    onSegment: (Segment) -> Unit,
    onOpen: (String) -> Unit,
    onNew: () -> Unit,
    workingChip: Boolean = false,
    offline: Boolean = false,
    bots: List<BotStats> = emptyList(),
    viewer: Viewer = Viewer.SINGLE,
    who: Who = Who.MINE,
    onWho: (Who) -> Unit = {},
) {
    val p = LocalPalette.current
    val segments = Segment.shown(workingChip)
    // Shared server: Mine or Everyone (web/team.ts filterTasks); a teammate's tasks show only under Everyone.
    val shown = TeamRule.filter(tasks, who, viewer)
    val everyone = viewer.shared && who == Who.ALL
    Scaffold(
        containerColor = p.bg,
        floatingActionButton = {
            androidx.compose.material3.ExtendedFloatingActionButton(onClick = onNew, containerColor = p.ink, contentColor = p.onInk,
                icon = { Icon(Icons.Filled.Add, null) }, text = { Text("New task", fontWeight = FontWeight.SemiBold) })
        },
        topBar = {
            TopAppBar(
                title = { Text("Tasks", fontWeight = FontWeight.SemiBold) },
                actions = { QuickLinkButton() },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
            )
        },
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize()) {
            val labels = segments.map { s ->
                val count = if (s == Segment.ACTIVE) shown.count { ViewRule.viewOf(it) == View.INPUT } else 0
                val label = Segment.label(s, workingChip)
                if (count > 0) "$label $count" else label
            }
            if (segments.size > 4) {
                // Five segments (Working as its own chip): equal widths cut "Needs you", so each
                // segment gets a width that follows its label.
                FittedSegments(labels, segments.indexOf(segment), { onSegment(segments[it]) },
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp))
            } else SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                segments.forEachIndexed { i, s ->
                    SegmentedButton(
                        selected = segment == s,
                        onClick = { onSegment(s) },
                        shape = SegmentedButtonDefaults.itemShape(i, segments.size),
                        icon = {},
                    ) {
                        Text(labels[i], maxLines = 1, softWrap = false, style = MaterialTheme.typography.labelMedium)
                    }
                }
            }
            if (viewer.shared) SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 4.dp)) {
                Who.entries.forEachIndexed { i, w ->
                    SegmentedButton(selected = who == w, onClick = { onWho(w) }, shape = SegmentedButtonDefaults.itemShape(i, Who.entries.size), icon = {}) {
                        Text(w.label, maxLines = 1, style = MaterialTheme.typography.labelMedium)
                    }
                }
            }
            if (offline) Text("Offline · view only", color = p.inkFaint, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            if (error != null) Text(error, color = p.danger, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            val rows = listFor(shown, segment, workingChip = workingChip)
            // The Bots section, under Active (the iPhone's): each Bot with its state; a tap opens its chat.
            val botRows = if (segment == Segment.ACTIVE) bots else emptyList()
            if (loaded && rows.isEmpty() && botRows.isEmpty()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text(
                        when (segment) {
                            Segment.ACTIVE -> if (everyone) "Nothing waits for anyone." else "Nothing needs you."
                            Segment.WORKING -> "No agent at work."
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
                    botsSection(botRows, onOpen)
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
                // Priority: an amber bolt before the title, and how long it still lasts when it has an end.
                val priority = t.isPriority()
                if (priority) {
                    Icon(Glyphs.Bolt, "Priority", tint = p.amber, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                }
                Text(t.title.ifBlank { "New task" }, fontWeight = FontWeight.Medium, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                if (priority) Priority.left(t)?.let { left ->
                    Text(left, style = MaterialTheme.typography.labelSmall, color = p.amber, fontWeight = FontWeight.Medium, maxLines = 1)
                    Spacer(Modifier.width(8.dp))
                }
                // Later: when it comes back, the reason it is there; else how long ago it changed.
                val back = t.remindAt?.takeIf { v == View.REMINDERS }
                Text(
                    back?.let { "Back " + RemindTimes.text(it.toLong()) } ?: ago(t.listTime.toLong()),
                    style = MaterialTheme.typography.labelSmall,
                    color = if (back != null) p.inkMuted else p.inkFaint,
                )
            }
            // Working: what the agent does now. Else what the task is about (the chip below already says Question or Done).
            // Waiting for room (server/placement.ts): the web's row says so; Start now is in its chat's header.
            val line = if (t.placeWait != null) "Waiting for room" else if (v == View.WORKING) t.now?.text?.let { "Now: $it" } ?: "Working" else t.preview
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

/** A segmented control whose segments are as wide as their labels need (weight by length), for five segments on a phone. */
@Composable
fun FittedSegments(labels: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    val outline = MaterialTheme.colorScheme.outline
    val shape = RoundedCornerShape(50)
    Row(modifier.height(40.dp).clip(shape).border(1.dp, outline, shape)) {
        labels.forEachIndexed { i, label ->
            if (i > 0) Box(Modifier.width(1.dp).fillMaxHeight().background(outline))
            val on = i == selected
            Box(
                Modifier.weight(label.length + 2f).fillMaxHeight()
                    .background(if (on) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent)
                    .selectable(selected = on, role = Role.Tab, onClick = { onSelect(i) }),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, maxLines = 1, softWrap = false, style = MaterialTheme.typography.labelMedium,
                    color = if (on) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface)
            }
        }
    }
}

/** "Just now" under a minute (Android's own text would say "0 minutes ago"), else "5 minutes ago", "Yesterday", … */
internal fun ago(at: Long, now: Long = System.currentTimeMillis()): String =
    if (now - at in 0 until 60_000) "Just now" else DateUtils.getRelativeTimeSpanString(at, now, DateUtils.MINUTE_IN_MILLIS).toString()
