package dev.taskdesk.mobile

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.api.ApiException
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.Folder
import dev.taskdesk.mobile.api.Place
import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.push.Push
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * The app's state, like ios/Taskdesk/Store.swift: the pairing, the task list and the open task's chat, read every 4 s
 * while the app is in front (the phone listener has no live channel).
 */
class Store(app: Application) : AndroidViewModel(app) {
    private val ctx get() = getApplication<Application>()

    val pairing = MutableStateFlow(Pairing.load(app))
    val tasks = MutableStateFlow<List<TaskItem>>(emptyList())
    val loaded = MutableStateFlow(false)
    val error = MutableStateFlow<String?>(null)
    val openTask = MutableStateFlow<String?>(null)
    val events = MutableStateFlow<List<ChatEvent>>(emptyList())
    val sending = MutableStateFlow(false)
    /** The note after a decision (the iPhone's toast): what happened, Undo where the action has one, Next task. */
    val toast = MutableStateFlow<Toast?>(null)
    val folders = MutableStateFlow<List<Folder>>(emptyList())
    val places = MutableStateFlow<List<Place>>(emptyList())
    private val _segment = MutableStateFlow(Segment.ACTIVE)
    val segment: StateFlow<Segment> = _segment

    private var poller: Job? = null

    fun setSegment(s: Segment) { _segment.value = s }

    /** A pairing link (the camera app, or pasted): true when it was one. */
    fun pair(link: String): Boolean {
        val p = Pairing.parse(link) ?: return false
        p.save(ctx)
        pairing.value = p
        tasks.value = emptyList()
        loaded.value = false
        refresh()
        Push.register(ctx)
        return true
    }

    fun unpair() {
        val p = pairing.value
        if (p != null) viewModelScope.launch { Push.unregister(ctx, p) }
        Pairing.clear(ctx)
        pairing.value = null
        tasks.value = emptyList()
        openTask.value = null
    }

    fun open(id: String?) {
        openTask.value = id
        events.value = emptyList()
        refresh()
    }

    /** Polls while the app is in front (MainActivity onStart / onStop). */
    fun start() {
        if (poller?.isActive == true) return
        poller = viewModelScope.launch {
            while (isActive) {
                refreshNow()
                delay(4_000)
            }
        }
    }

    fun stop() { poller?.cancel(); poller = null }

    fun refresh() { viewModelScope.launch { refreshNow() } }

    private suspend fun refreshNow() {
        val p = pairing.value ?: return
        val api = Api(p)
        try {
            tasks.value = api.tasks()
            loaded.value = true
            openTask.value?.let { id -> events.value = api.events(id) }
            error.value = null
        } catch (e: Exception) {
            error.value = e.message
        }
    }

    /** A reply from the box. It answers the open question card (`askId`), as on the web. */
    fun reply(text: String, askId: String? = null) {
        val p = pairing.value ?: return
        val id = openTask.value ?: return
        if (text.isBlank()) return
        sending.value = true
        viewModelScope.launch {
            try {
                Api(p).reply(id, text.trim(), askId = askId)
                refreshNow()
            } catch (e: Exception) {
                error.value = e.message
            } finally {
                sending.value = false
            }
        }
    }

    data class Toast(val text: String, val undo: (() -> Unit)? = null, val next: String? = null, val at: Long = System.currentTimeMillis())

    /** The task that waited longest in Needs you, other than this one: the toast's Next. */
    fun nextNeedsYou(after: String?): String? =
        tasks.value.filter { it.id != after && ViewRule.viewOf(it) == View.INPUT && ViewRule.needsYou(it) }.minByOrNull { it.updatedAt }?.id

    /** Runs one call for the task and reads the task again. false: it failed (the error shows). */
    private suspend fun call(block: suspend (Api) -> Unit): Boolean {
        val p = pairing.value ?: return false
        return try {
            block(Api(p))
            refreshNow()
            true
        } catch (e: ApiException) {
            error.value = if (e.code == 403) e.message.takeUnless { it.isNullOrBlank() } ?: "Only the owner can do this." else e.message
            false
        } catch (e: Exception) {
            error.value = e.message
            false
        }
    }

    fun action(id: String, name: String, body: Map<String, Any?> = emptyMap(), then: (() -> Unit)? = null) {
        viewModelScope.launch { if (call { it.action(id, name, body) }) then?.invoke() }
    }

    private fun decided(id: String, text: String, undo: (() -> Unit)? = null, leave: Boolean = false) {
        toast.value = Toast(text, undo, nextNeedsYou(id))
        if (leave && openTask.value == id) open(null)
    }

    /** One option (or several of a `multi` card): their replies as one answer to the card. */
    fun pick(card: ChatEvent, indices: List<Int>) {
        val id = openTask.value ?: return
        val opts = card.options.orEmpty()
        val replies = indices.filter { it in opts.indices && !opts[it].isRemind }.map { opts[it].replyText }
        if (replies.isEmpty()) return
        viewModelScope.launch {
            if (call { it.reply(id, Cards.combine(replies), askId = card.id) }) decided(id, "Sent")
        }
    }

    /** "?" under an option or a next step: the agent explains it in the chat; nothing is picked. */
    fun explain(cardId: String, index: Int) {
        val id = openTask.value ?: return
        action(id, "explain", mapOf("cardId" to cardId, "index" to index))
    }

    /** Next steps of the done card: "here" ones go on in this task; each "new" one starts its own task. */
    fun next(card: ChatEvent, indices: List<Int>) {
        val id = openTask.value ?: return
        val steps = card.nextSteps.orEmpty()
        val picks = indices.filter { it in steps.indices && !steps[it].isRemind }
        if (picks.isEmpty()) return
        val allNew = picks.all { steps[it].kind == "new" }
        val body: Map<String, Any?> = if (picks.size == 1) mapOf("index" to picks[0]) else mapOf("indices" to picks)
        action(id, "next", body) { decided(id, if (allNew) "Started as a new task" else "Sent", leave = allNew) }
    }

    fun todo(index: Int, done: Boolean) {
        val id = openTask.value ?: return
        action(id, "todo", mapOf("index" to index, "done" to done))
    }

    /** A command of a question card (never free text; secret commands stay on the web). */
    fun runCommand(card: ChatEvent, index: Int) {
        val id = openTask.value ?: return
        action(id, "card-command", mapOf("askId" to card.id, "index" to index)) { toast.value = Toast("Command sent") }
    }

    fun archive(id: String) {
        val wf = tasks.value.firstOrNull { it.id == id }?.hasWorkflow == true
        action(id, "archive") { decided(id, if (wf) "Back in Workflows" else "Archived", undo = { action(id, "unarchive") }, leave = true) }
    }

    fun unarchive(id: String) = action(id, "unarchive") { toast.value = Toast("Back in Active") }

    /** Hides the task until `until` (ms). */
    fun remind(id: String, until: Long) =
        action(id, "remind", mapOf("until" to until)) { decided(id, "Reminder set · back ${RemindTimes.text(until)}", undo = { action(id, "unremind") }, leave = true) }

    /** The agent's own reminder: a remind option of a card (`askId`, `option`) or a remind step of the done card (`step`).
     *  The server reads its time and keeps its follow-up. */
    fun remindFrom(id: String, from: Map<String, Any?>) =
        action(id, "remind", from) {
            val until = tasks.value.firstOrNull { it.id == id }?.remindAt?.toLong()
            decided(id, until?.let { "Reminder set · back ${RemindTimes.text(it)}" } ?: "Reminder set", undo = { action(id, "unremind") }, leave = true)
        }

    fun stop(id: String) = action(id, "stop")
    fun resume(id: String) = action(id, "resume")
    fun rename(id: String, title: String) { if (title.isNotBlank()) action(id, "rename", mapOf("title" to title.trim())) }

    /** The folders and places for a new task. */
    fun loadNewTask() {
        val p = pairing.value ?: return
        viewModelScope.launch {
            runCatching { folders.value = Api(p).folders() }.onFailure { error.value = it.message }
            runCatching { places.value = Api(p).places() }
        }
    }

    /** Starts a task and opens it. */
    fun newTask(prompt: String, cwd: String, place: String?, done: () -> Unit) {
        val p = pairing.value ?: return
        if (prompt.isBlank() || cwd.isBlank()) return
        sending.value = true
        viewModelScope.launch {
            try {
                val t = Api(p).newTask(prompt.trim(), cwd, place)
                done()
                open(t.id)
            } catch (e: Exception) {
                error.value = e.message
            } finally {
                sending.value = false
            }
        }
    }
}
