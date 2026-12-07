package dev.taskdesk.mobile.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.WorkRules
import dev.taskdesk.mobile.api.TaskItem

/**
 * A Bot's work list on the phone, read only (web WorkList.tsx, iPhone BotSheet): what it does now, what waits, its
 * routines with what each checks and how the last run ended, and Done folded. The Bot keeps the list itself.
 */
@Composable
fun WorkDialog(task: TaskItem, onDismiss: () -> Unit) {
    val p = LocalPalette.current
    val uri = LocalUriHandler.current
    val all = WorkRules.sorted(task.work)
    val open = all.filter { it.status != "done" }
    val done = all.filter { it.status == "done" }
    val jobs = task.workflow?.jobs ?: emptyList()
    var showDone by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Work") },
        text = {
            Column(Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (open.isEmpty()) Text("Nothing in progress or waiting.", color = p.inkMuted)
                open.forEach { w -> Item(w) { u -> uri.openUri(u) } }
                if (jobs.isNotEmpty()) {
                    Text("On a schedule", style = MaterialTheme.typography.labelMedium, color = p.inkFaint)
                    jobs.forEach { j ->
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("↻ " + (j.title?.takeIf { it.isNotBlank() } ?: j.prompt?.take(60) ?: j.cron), style = MaterialTheme.typography.bodyMedium)
                            j.about?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
                            Text(if (j.paused != null) "Paused" else j.cron, style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
                            j.last?.let { l -> Text("● " + WorkRules.lastText(l), style = MaterialTheme.typography.labelSmall, color = when (l.end) { "failed" -> p.danger; "quiet" -> p.live; else -> p.info }) }
                        }
                    }
                }
                if (done.isNotEmpty()) {
                    TextButton(onClick = { showDone = !showDone }) { Text(if (showDone) "Hide done" else "Show done (${done.size})") }
                    if (showDone) done.forEach { w -> Item(w) { u -> uri.openUri(u) } }
                }
                Text("The Bot keeps this list itself. Ask it in the chat to add or change work.", style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close") } },
    )
}

@Composable
private fun Item(w: TaskItem.WorkItem, open: (String) -> Unit) {
    val p = LocalPalette.current
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(when (w.status) { "done" -> "✓"; "doing" -> "◐"; else -> "○" }, color = when (w.status) { "done" -> p.live; "doing" -> p.info; else -> p.inkFaint })
        Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
            if (w.url != null) TextButton(onClick = { open(w.url) }, contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp)) { Text(w.title) }
            else Text(w.title, style = MaterialTheme.typography.bodyMedium)
            w.note?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
            val facts = listOfNotNull(WorkRules.label(w.status), w.from?.let { "from $it" }).joinToString(" · ")
            Text(facts, style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
        }
    }
}
