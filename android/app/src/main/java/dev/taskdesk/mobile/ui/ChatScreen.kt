package dev.taskdesk.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.TextButton
import androidx.compose.runtime.remember
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.Cards
import dev.taskdesk.mobile.RemindTimes
import dev.taskdesk.mobile.View
import dev.taskdesk.mobile.ViewRule
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.TaskItem

/** The rows the phone shows; the orchestrator's own notes and empty rows stay out, as on the iPhone. */
fun shownEvents(events: List<ChatEvent>): List<ChatEvent> =
    events.filter { e ->
        when (e.kind) {
            "user", "assistant" -> !e.text.isNullOrBlank()
            "orchestrator" -> false
            else -> true
        }
    }

/** What the chat menu does for the open task. */
class TaskActions(
    val later: (Long) -> Unit,
    val archive: () -> Unit,
    val unarchive: () -> Unit,
    val stop: () -> Unit,
    val resume: () -> Unit,
    val rename: (String) -> Unit,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    task: TaskItem?,
    events: List<ChatEvent>,
    sending: Boolean,
    error: String?,
    cards: CardActions,
    actions: TaskActions,
    onBack: () -> Unit,
    onSend: (String, String?) -> Unit,
) {
    val p = LocalPalette.current
    val archived = task?.status == "archived"
    // The open card (web/dock.ts): drawn whole as the last thing in the chat, right above the reply box.
    val dock = Cards.dockOf(events, task != null && !archived)
    val answers = Cards.cardAnswers(events)
    val doneAnswers = Cards.doneAnswers(events)
    // A message that only picked an option or a step is not shown again as a bubble: its card shows the pick.
    val picks = answers.values.filter { it.picked.isNotEmpty() }.map { it.evId }.toSet() + doneAnswers.values.map { it.evId }
    val rows = shownEvents(events).filter { it.id != dock.card?.id && it.id !in picks && it.hidden == null }
    val archiveUnder = if (task == null) null else Cards.replyArchive(events, dock, task.busy, task.status, task.pending)
    val list = rememberLazyListState()
    var draft by rememberSaveable(task?.id) { mutableStateOf("") }
    var menu by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf(false) }
    val total = rows.size + (if (dock.card != null) 1 else 0)
    LaunchedEffect(total, dock.card?.id) { if (total > 0) list.animateScrollToItem(total - 1) }
    Scaffold(
        containerColor = p.bg,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(task?.title ?: "", maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold)
                        if (task != null) {
                            val v = ViewRule.viewOf(task)
                            Text(
                                if (v == View.WORKING) task.now?.text ?: "Working" else task.folderName,
                                style = MaterialTheme.typography.labelSmall,
                                color = if (v == View.WORKING) p.live else p.inkFaint,
                                maxLines = 1,
                            )
                        }
                    }
                },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = {
                    if (task != null) {
                        if (archived) TextButton(onClick = actions.unarchive) { Text("Unarchive") } else TextButton(onClick = actions.archive) { Text("Archive") }
                        Box {
                            IconButton(onClick = { menu = true }) { Icon(Icons.Filled.MoreVert, "More") }
                            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                                if (!archived) RemindTimes.presets().forEach { pr ->
                                    DropdownMenuItem(text = { Text("Later: ${pr.label}") }, onClick = { menu = false; actions.later(pr.at) })
                                }
                                if (task.busy) DropdownMenuItem(text = { Text("Stop") }, onClick = { menu = false; actions.stop() })
                                else if (task.pending in setOf("stopped", "error", "limit")) DropdownMenuItem(text = { Text("Resume") }, onClick = { menu = false; actions.resume() })
                                DropdownMenuItem(text = { Text("Rename") }, onClick = { menu = false; renaming = true })
                            }
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
            )
        },
        bottomBar = {
            Column(Modifier.background(p.bg).navigationBarsPadding().imePadding()) {
                if (error != null) Text(error, color = p.danger, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 16.dp))
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.Bottom) {
                    OutlinedTextField(
                        value = draft,
                        onValueChange = { draft = it },
                        placeholder = { Text(dock.ask?.let { a -> a.input?.placeholder ?: "Answer" } ?: "Reply") },
                        modifier = Modifier.weight(1f),
                        maxLines = 6,
                        shape = RoundedCornerShape(20.dp),
                    )
                    IconButton(
                        enabled = draft.isNotBlank() && !sending,
                        // The box answers the open question card (askId), as on the web; else a plain reply.
                        onClick = { onSend(draft, dock.ask?.id); draft = "" },
                    ) { Icon(Icons.AutoMirrored.Filled.Send, "Send") }
                }
            }
        },
    ) { pad ->
        LazyColumn(
            Modifier.padding(pad).fillMaxSize(),
            state = list,
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(rows, key = { it.id }) { e ->
                when (e.kind) {
                    "ask" -> PastAskCard(e, answers[e.id])
                    "done" -> PastDoneCard(e, doneAnswers[e.id])
                    else -> EventRow(e)
                }
                if (e.id == archiveUnder) TextButton(onClick = actions.archive) { Text("Archive") }
            }
            dock.card?.let { c ->
                item(key = "open-" + c.id) {
                    if (c.kind == "done") OpenDoneCard(c, cards) else OpenAskCard(c, cards)
                }
            }
        }
    }
    if (renaming && task != null) {
        var title by rememberSaveable(task.id) { mutableStateOf(task.title) }
        AlertDialog(
            onDismissRequest = { renaming = false },
            title = { Text("Rename") },
            text = { OutlinedTextField(value = title, onValueChange = { title = it }, singleLine = true) },
            confirmButton = { TextButton(onClick = { renaming = false; actions.rename(title) }) { Text("Rename") } },
            dismissButton = { TextButton(onClick = { renaming = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun EventRow(e: ChatEvent) {
    val p = LocalPalette.current
    when (e.kind) {
        "user" -> Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
            Column(Modifier.widthIn(max = 320.dp).background(p.bubble, RoundedCornerShape(16.dp)).padding(horizontal = 12.dp, vertical = 8.dp)) {
                Text(e.text.orEmpty(), color = p.ink)
                if (e.queued == true) Text("Queued", style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
            }
        }
        "assistant" -> Markdown(e.text.orEmpty())
        "tool" -> Text(
            listOfNotNull(e.name, e.summary?.takeIf { it.isNotBlank() }).joinToString(" · "),
            style = MaterialTheme.typography.labelMedium,
            color = if (e.isError == true) p.danger else p.inkFaint,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        "error" -> Text(e.text.orEmpty(), color = p.danger, style = MaterialTheme.typography.bodyMedium)
        "command" -> Text("$ ${e.label ?: e.command.orEmpty()}${e.exitCode?.let { " · exit $it" } ?: ""}", style = MaterialTheme.typography.labelMedium, color = p.inkFaint)
        else -> {
            val text = e.text ?: e.summary ?: return
            Text(text, style = MaterialTheme.typography.labelMedium, color = p.inkFaint, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
    }
}
