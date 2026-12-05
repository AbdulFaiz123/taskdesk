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
import androidx.compose.material3.ExperimentalMaterial3Api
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(task: TaskItem?, events: List<ChatEvent>, sending: Boolean, error: String?, onBack: () -> Unit, onSend: (String) -> Unit) {
    val p = LocalPalette.current
    val rows = shownEvents(events)
    val list = rememberLazyListState()
    var draft by rememberSaveable(task?.id) { mutableStateOf("") }
    LaunchedEffect(rows.size) { if (rows.isNotEmpty()) list.animateScrollToItem(rows.size - 1) }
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
                        placeholder = { Text("Reply") },
                        modifier = Modifier.weight(1f),
                        maxLines = 6,
                        shape = RoundedCornerShape(20.dp),
                    )
                    IconButton(
                        enabled = draft.isNotBlank() && !sending,
                        onClick = { onSend(draft); draft = "" },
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
            items(rows, key = { it.id }) { EventRow(it) }
        }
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
        "ask" -> Card(if (e.answered == true || e.closed != null) "Question" else "Needs you", strong = e.answered != true && e.closed == null) {
            Markdown(e.question.orEmpty())
            e.context?.takeIf { it.isNotBlank() }?.let { Text(it, color = p.inkMuted, style = MaterialTheme.typography.bodyMedium) }
            e.options.orEmpty().forEachIndexed { i, o ->
                Column(Modifier.fillMaxWidth().border(1.dp, p.line, RoundedCornerShape(10.dp)).padding(10.dp)) {
                    Text("${i + 1}. ${o.label}", fontWeight = FontWeight.Medium, color = p.ink)
                    o.description?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
                }
            }
            e.closed?.let { Text("Closed: $it", style = MaterialTheme.typography.bodySmall, color = p.inkFaint) }
        }
        "done" -> Card("Done", strong = true) {
            Markdown(e.summary.orEmpty())
            e.nextSteps.orEmpty().forEach { s -> Text("→ ${s.label}", color = p.inkMuted, style = MaterialTheme.typography.bodyMedium) }
        }
        "error" -> Text(e.text.orEmpty(), color = p.danger, style = MaterialTheme.typography.bodyMedium)
        "command" -> Text("$ ${e.label ?: e.command.orEmpty()}${e.exitCode?.let { " · exit $it" } ?: ""}", style = MaterialTheme.typography.labelMedium, color = p.inkFaint)
        else -> {
            val text = e.text ?: e.summary ?: return
            Text(text, style = MaterialTheme.typography.labelMedium, color = p.inkFaint, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** The raised card of the Mac app (Theme.swift raisedCard) with its head. */
@Composable
private fun Card(title: String, strong: Boolean, content: @Composable () -> Unit) {
    val p = LocalPalette.current
    Column(
        Modifier.fillMaxWidth().background(p.surface, RoundedCornerShape(12.dp)).border(0.5.dp, p.line, RoundedCornerShape(12.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(title, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = if (strong) p.ink else p.inkMuted)
        content()
    }
}
