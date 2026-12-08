package dev.taskdesk.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.RadioButton
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.size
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
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.unit.sp
import dev.taskdesk.mobile.Attachments
import dev.taskdesk.mobile.Cards
import dev.taskdesk.mobile.Media
import dev.taskdesk.mobile.Picks
import dev.taskdesk.mobile.PlanRules
import dev.taskdesk.mobile.Quote
import dev.taskdesk.mobile.api.Model
import dev.taskdesk.mobile.RemindTimes
import dev.taskdesk.mobile.View
import dev.taskdesk.mobile.ViewRule
import dev.taskdesk.mobile.Priority
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.TaskItem

/** The rows the phone shows; the orchestrator's own notes and empty rows stay out, as on the iPhone. */
fun shownEvents(events: List<ChatEvent>): List<ChatEvent> =
    events.filter { e ->
        when (e.kind) {
            // A voice message has no text until it is transcribed.
            "user" -> !e.text.isNullOrBlank() || e.voice != null
            "assistant" -> !e.text.isNullOrBlank()
            "orchestrator" -> false
            // The step list's own tool calls: the steps line above the reply box shows them (Steps.kt).
            "tool" -> e.name !in PlanRules.TOOLS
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
    /** The model picker: `provider` "auto" for Automatic. */
    val model: (provider: String, model: String?) -> Unit,
    val loadModels: () -> Unit,
    /** Report a bug about this task (its steps can go along). */
    val reportBug: () -> Unit = {},
    /** Priority on (`minutes`: null or 0 until turned off) or off (Priority.kt). */
    val priority: (on: Boolean, minutes: Int?) -> Unit = { _, _ -> },
    /** A task that waits for room starts on the server now (POST /api/tasks/:id/start-now). */
    val startNow: () -> Unit = {},
)

/** The reply box's side: send (text, files, a voice message) and dictation. */
class ReplyActions(
    val send: (text: String, askId: String?, files: List<android.net.Uri>, voice: ByteArray?, failed: (String) -> Unit) -> Unit,
    val dictate: (ByteArray, (String) -> Unit) -> Unit,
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
    reply: ReplyActions,
    offline: Boolean,
    voiceOn: Boolean,
    models: List<Model>,
    providerNames: Map<String, String>,
    onBack: () -> Unit,
    approvals: (@Composable () -> Unit)? = null,
    /** The server browser's live view (only when the server has one). */
    openBrowser: (() -> Unit)? = null,
    /** Opens a page of the preview (the task's `previews`) full screen. */
    openPreview: ((TaskItem.PreviewRef) -> Unit)? = null,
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
    val steps = remember(events) { PlanRules.ofChat(events) }
    val list = rememberLazyListState()
    var draft by rememberSaveable(task?.id) { mutableStateOf("") }
    var menu by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf(false) }
    var working by remember { mutableStateOf(false) }
    var files by remember(task?.id) { mutableStateOf<List<android.net.Uri>>(emptyList()) }
    val total = rows.size + (if (dock.card != null) 1 else 0)
    LaunchedEffect(total, dock.card?.id) { if (total > 0) list.animateScrollToItem(total - 1) }
    Scaffold(
        containerColor = p.bg,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(task?.title ?: "", maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleMedium.copy(lineHeight = 20.sp))
                        if (task != null) {
                            val v = ViewRule.viewOf(task)
                            val waiting = task.placeWait
                            Text(
                                when {
                                    // Waiting for room (server/placement.ts): the web's chip (its reason is in the chat's status row).
                                    waiting != null -> "Waiting for room"
                                    v == View.WORKING -> task.now?.text ?: "Working"
                                    else -> task.folderName
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = if (waiting != null) p.inkMuted else if (v == View.WORKING) p.live else p.inkFaint,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = {
                    if (task != null && openPreview != null) PreviewsButton(task.previews.orEmpty(), openPreview)
                    openBrowser?.let { IconButton(onClick = it) { Icon(Glyphs.Globe, "Server browser") } }
                    if (task != null) {
                        if (task.placeWait != null && !archived) TextButton(onClick = actions.startNow, enabled = !offline) { Text("Start now") }
                        if (archived) TextButton(onClick = actions.unarchive) { Text("Unarchive") } else IconButton(onClick = actions.archive) { Icon(Glyphs.Archive, "Archive") }
                        Box {
                            IconButton(onClick = { menu = true }) { Icon(Icons.Filled.MoreVert, "More") }
                            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                                if (!archived) RemindTimes.presets().forEach { pr ->
                                    DropdownMenuItem(text = { Text("Later: ${pr.label}") }, onClick = { menu = false; actions.later(pr.at) })
                                }
                                // Priority: pinned at the top, its cards push as urgent (Priority.kt).
                                if (task.isPriority()) DropdownMenuItem(
                                    text = { Text("Priority off") },
                                    leadingIcon = { Icon(Glyphs.Bolt, null, tint = p.amber) },
                                    onClick = { menu = false; actions.priority(false, null) },
                                ) else if (!archived) Priority.CHOICES.forEach { c ->
                                    DropdownMenuItem(
                                        text = { Text("Make priority: ${c.label.replaceFirstChar { it.lowercase() }}") },
                                        leadingIcon = { Icon(Glyphs.Bolt, null, tint = p.amber) },
                                        onClick = { menu = false; actions.priority(true, c.minutes.takeIf { it > 0 }) },
                                    )
                                }
                                if (task.busy) DropdownMenuItem(text = { Text("Stop") }, onClick = { menu = false; actions.stop() })
                                else if (task.pending in setOf("stopped", "error", "limit")) DropdownMenuItem(text = { Text("Resume") }, onClick = { menu = false; actions.resume() })
                                if (task.isBot) DropdownMenuItem(text = { Text("Work") }, onClick = { menu = false; working = true })
                                DropdownMenuItem(text = { Text("Rename") }, onClick = { menu = false; renaming = true })
                                if (!archived && task.incognito != true) DropdownMenuItem(text = { Text("Model…") }, onClick = { menu = false; actions.loadModels(); picking = true })
                                DropdownMenuItem(text = { Text("Report a bug") }, onClick = { menu = false; actions.reportBug() })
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
                if (offline) Text("Offline · view only", color = p.inkFaint, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
                // The agent's steps (Claude Code's own list, PlanRules.kt), from two on, while one is open.
                // Only while the agent works, like the web (web/Chat.tsx): an idle task has no step in progress to show.
                if (task != null && (task.busy || task.status == "working") && PlanRules.shows(steps)) StepStrip(steps!!, Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
                ReplyBox(
                    placeholder = dock.ask?.let { a -> a.input?.placeholder ?: "Answer" } ?: "Reply",
                    text = draft,
                    onText = { draft = it },
                    files = files,
                    onFiles = { files = it },
                    canSend = !sending && !offline && task != null,
                    voice = voiceOn,
                    // The box answers the open question card (askId), as on the web; else a plain reply. Text that was not
                    // sent comes back into the box.
                    onSend = {
                        val text = draft
                        reply.send(text, dock.ask?.id, files, null) { back -> draft = if (draft.isBlank()) back else back + "\n" + draft }
                        draft = ""; files = emptyList()
                    },
                    onVoice = { wav -> reply.send("", dock.ask?.id, emptyList(), wav) {} },
                    onDictate = { wav -> reply.dictate(wav) { t -> if (t.isNotBlank()) draft = if (draft.isBlank()) t else draft.trimEnd() + " " + t } },
                )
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
                    "ask" -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { PastAskCard(e, answers[e.id]); MediaList(Media.of(e)) }
                    "done" -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { PastDoneCard(e, doneAnswers[e.id]); MediaList(Media.of(e)) }
                    else -> EventRow(e)
                }
                if (e.id == archiveUnder) TextButton(onClick = actions.archive) { Text("Archive") }
            }
            // The agent stopped (the person's Stop, or an error it could not get past after its own tries): the web's
            // "The agent stopped · Resume" line; Resume lets it go on where it was (POST /api/tasks/:id/resume).
            if (task != null && !archived && !task.busy && task.status == "input" && task.pending in setOf("error", "stopped")) {
                item(key = "resume") {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            if (task.pending == "error") "The agent stopped after an error" else "The agent stopped",
                            style = MaterialTheme.typography.bodySmall, color = p.inkMuted, modifier = Modifier.weight(1f),
                        )
                        OutlinedButton(onClick = actions.resume, enabled = !offline) { Text("Resume") }
                    }
                }
            }
            approvals?.let { a -> item(key = "approvals") { a() } }
            dock.card?.let { c ->
                item(key = "open-" + c.id) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        MediaList(Media.of(c))
                        if (c.kind == "done") OpenDoneCard(c, cards) else OpenAskCard(c, cards)
                    }
                }
            }
        }
    }
    if (working && task != null) WorkDialog(task) { working = false }
    if (picking && task != null) {
        ModelDialog(task, models, providerNames, onDismiss = { picking = false }) { prov, m -> picking = false; actions.model(prov, m) }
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

/** The quote of a reply: whose message, then its lines, with a bar on the left (the web's `QuoteBlock`). */
@Composable
private fun QuoteBlock(q: Quote.Of) {
    val p = LocalPalette.current
    Row(Modifier.padding(bottom = 6.dp).height(IntrinsicSize.Min)) {
        Box(Modifier.width(3.dp).fillMaxHeight().background(p.inkFaint, RoundedCornerShape(2.dp)))
        Column(Modifier.padding(start = 8.dp)) {
            Text(Quote.whoLabel(q.who), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Medium, color = p.inkMuted)
            Text(q.excerpt, style = MaterialTheme.typography.bodySmall, color = p.inkMuted, maxLines = Quote.LINES + 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun EventRow(e: ChatEvent) {
    val p = LocalPalette.current
    when (e.kind) {
        "user" -> Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
            val (whole, attached) = Attachments.split(e.text.orEmpty())
            // A reply to an earlier message (web/quote.ts): its quote shows as a block above the text.
            val (quote, withPicks) = remember(whole) { Quote.split(whole) }
            // Elements picked in the desktop app's preview: a short list under the text, never the block the agent reads.
            val (body, picked) = remember(withPicks) { Picks.split(withPicks) }
            val refs = remember(e.text) { Attachments.imageRefs(e.text.orEmpty()) }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Column(Modifier.widthIn(max = 320.dp).background(p.bubble, RoundedCornerShape(16.dp)).padding(horizontal = 12.dp, vertical = 8.dp)) {
                    quote?.let { QuoteBlock(it) }
                    e.voice?.let { v ->
                        if (v.id != null) VoicePlay(v.id, v.seconds)
                        if (v.state == "pending") Text("Transcribing…", style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
                    }
                    if (v0(e) == "failed") Text("Could not transcribe", style = MaterialTheme.typography.labelSmall, color = p.danger)
                    if (body.isNotBlank()) {
                        if (refs.isEmpty()) Text(body, color = p.ink) else RefText(body, refs, attached.filter(Media::isMedia), p.ink)
                    }
                    if (picked.isNotEmpty()) PickedList(picked)
                    attached.filterNot(Media::isMedia).forEach { Text("📎 " + it.substringAfterLast('/'), style = MaterialTheme.typography.labelMedium, color = p.inkMuted) }
                    if (e.queued == true) Text("Queued", style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
                }
                MediaList(attached.filter(Media::isMedia))
            }
        }
        "assistant" -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { Markdown(e.text.orEmpty()); MediaList(Media.of(e)) }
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

/** Which model the task runs on: Automatic, or one model of a provider (GET /api/models), grouped by provider. */
@Composable
fun ModelDialog(task: TaskItem, models: List<Model>, names: Map<String, String>, onDismiss: () -> Unit, onPick: (provider: String, model: String?) -> Unit) {
    val p = LocalPalette.current
    val auto = task.route != null
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Model") },
        text = {
            LazyColumn(Modifier.heightIn(max = 420.dp)) {
                item { ModelRow("Automatic", "Taskdesk picks per turn", auto) { onPick("auto", null) } }
                models.groupBy { it.provider }.forEach { (prov, list) ->
                    item { Text(names[prov] ?: prov, style = MaterialTheme.typography.labelSmall, color = p.inkFaint, modifier = Modifier.padding(top = 12.dp, bottom = 4.dp)) }
                    items(list, key = { prov + "/" + it.id }) { m ->
                        ModelRow(m.label.ifBlank { m.id }, null, !auto && (task.provider ?: "claude") == prov && task.model == m.id) { onPick(prov, m.id) }
                    }
                }
                if (models.isEmpty()) item { Text("Loading…", color = p.inkFaint, modifier = Modifier.padding(top = 12.dp)) }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close") } },
    )
}

@Composable
private fun ModelRow(label: String, sub: String?, selected: Boolean, onClick: () -> Unit) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        RadioButton(selected = selected, onClick = onClick)
        Column {
            Text(label, color = p.ink)
            if (sub != null) Text(sub, style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
        }
    }
}

private fun v0(e: ChatEvent) = e.voice?.state

/** The elements a message picked in the desktop app's preview (web/Chat.tsx `PickedList`): one row each. */
@Composable
private fun PickedList(picks: List<Picks.Shown>) {
    val p = LocalPalette.current
    Column(Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        picks.forEach { pk ->
            Row(Modifier.background(p.surface, RoundedCornerShape(8.dp)).padding(horizontal = 8.dp, vertical = 5.dp), verticalAlignment = Alignment.Top) {
                androidx.compose.material3.Icon(Glyphs.Picked, "Picked element", tint = p.inkMuted, modifier = Modifier.padding(end = 6.dp).size(16.dp))
                Column {
                    Text(
                        (if (pk.n > 0) "image #${pk.n} · " else "") + pk.what,
                        style = MaterialTheme.typography.labelMedium, color = p.ink, maxLines = 2, overflow = TextOverflow.Ellipsis,
                    )
                    if (pk.source.isNotBlank()) Text(
                        pk.source, style = MaterialTheme.typography.labelSmall.copy(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace),
                        color = p.inkMuted, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}
