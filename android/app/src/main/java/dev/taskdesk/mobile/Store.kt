package dev.taskdesk.mobile

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import android.net.Uri
import android.provider.OpenableColumns
import dev.taskdesk.mobile.api.AccountUsage
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.api.ApiException
import dev.taskdesk.mobile.api.BotStats
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.Folder
import dev.taskdesk.mobile.api.Me
import dev.taskdesk.mobile.api.Model
import dev.taskdesk.mobile.api.Place
import dev.taskdesk.mobile.api.ProviderUsage
import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.api.TodosPage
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
    /** Protected: requests, accesses, the computer guard and website logins (phase 4). */
    val vault = dev.taskdesk.mobile.vault.VaultModel(app, viewModelScope, pairing)
    private val cache = ChatCache(app)
    private val prefs = app.getSharedPreferences("behavior", 0)
    val tasks = MutableStateFlow(if (Pairing.load(app) != null) cache.tasks() else emptyList())
    val loaded = MutableStateFlow(false)
    val error = MutableStateFlow<String?>(null)
    val openTask = MutableStateFlow<String?>(null)
    val events = MutableStateFlow<List<ChatEvent>>(emptyList())
    val sending = MutableStateFlow(false)
    /** The note after a decision (the iPhone's toast): what happened, Undo where the action has one, Next task. */
    val toast = MutableStateFlow<Toast?>(null)
    val folders = MutableStateFlow<List<Folder>>(emptyList())
    val places = MutableStateFlow<List<Place>>(emptyList())
    /** The Taskdesk did not answer the last read: the app shows what it has and sends nothing (view only, like the iPhone). */
    val offline = MutableStateFlow(false)
    val tab = MutableStateFlow(Tab.TASKS)
    val me = MutableStateFlow<Me?>(null)
    val models = MutableStateFlow<List<Model>>(emptyList())
    val todos = MutableStateFlow(TodosPage())
    val bots = MutableStateFlow<List<BotStats>>(emptyList())
    val accounts = MutableStateFlow<List<AccountUsage>>(emptyList())
    val providers = MutableStateFlow<List<ProviderUsage>>(emptyList())
    /** What another app shared to Taskdesk (the share sheet): it starts a new task with it. */
    val shared = MutableStateFlow<Shared?>(null)
    /** Settings › Behavior: open the next task in Needs you after Archive or a reminder (this device, off by default). */
    val autoNext = MutableStateFlow(prefs.getBoolean("autoNext", false))
    private var botsAt = 0L
    private val _segment = MutableStateFlow(Segment.ACTIVE)
    val segment: StateFlow<Segment> = _segment

    private var poller: Job? = null

    fun setSegment(s: Segment) { _segment.value = s }

    enum class Tab { TASKS, TODOS, SETTINGS }
    data class Shared(val text: String, val uris: List<Uri>)

    fun setTab(t: Tab) {
        tab.value = t
        when (t) {
            Tab.TODOS -> loadTodos()
            Tab.SETTINGS -> { loadMe(); loadUsage() }
            Tab.TASKS -> Unit
        }
    }

    fun setAutoNext(on: Boolean) { autoNext.value = on; prefs.edit().putBoolean("autoNext", on).apply() }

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

    /** "Try the demo": sample tasks answered inside the app (Demo.kt), until the person leaves it in Settings. */
    fun tryDemo() {
        Demo.reset()
        Pairing.demo.save(ctx)
        pairing.value = Pairing.demo
        tasks.value = emptyList()
        loaded.value = false
        refresh()
    }

    fun unpair() {
        val p = pairing.value
        if (p != null && !p.isDemo) viewModelScope.launch { Push.unregister(ctx, p) }
        vault.forgetAll()
        Pairing.clear(ctx)
        cache.clear()
        pairing.value = null
        tasks.value = emptyList()
        openTask.value = null
    }

    fun open(id: String?) {
        openTask.value = id
        events.value = id?.let { cache.events(it) }.orEmpty()
        refresh()
    }

    /** Polls while the app is in front (MainActivity onStart / onStop). */
    fun start() {
        if (pairing.value?.isDemo != true) vault.start()
        if (poller?.isActive == true) return
        poller = viewModelScope.launch {
            while (isActive) {
                refreshNow()
                delay(4_000)
            }
        }
    }

    fun stop() { poller?.cancel(); poller = null; vault.stop() }

    fun refresh() { viewModelScope.launch { refreshNow() } }

    private suspend fun refreshNow() {
        val p = pairing.value ?: return
        val api = Api(p)
        try {
            val list = api.tasks()
            tasks.value = list
            loaded.value = true
            cache.saveTasks(list)
            openTask.value?.let { id -> val ev = api.events(id); if (openTask.value == id) { events.value = ev; cache.saveEvents(id, ev) } }
            if (offline.value) error.value = null
            offline.value = false
            if (me.value == null) runCatching { me.value = api.me() }
            // The Bots section: read every 20 s while the task list is in front.
            val now = System.currentTimeMillis()
            if (tab.value == Tab.TASKS && openTask.value == null && now - botsAt > 20_000) {
                botsAt = now
                runCatching { bots.value = api.bots() }
            }
        } catch (e: ApiException) {
            // Code 0: no answer at all (Api.sendRaw); else the Taskdesk answered with an error.
            if (e.code == 0) { offline.value = true; loaded.value = true } else error.value = e.message
        } catch (e: Exception) {
            // Out of reach (no tailnet, the Taskdesk is down): view only with what the cache has.
            offline.value = true
            loaded.value = true
        }
    }

    /** A reply from the box. It answers the open question card (`askId`), as on the web. `files`: attachments, saved
     *  first and named in the message. `voice`: a recording (WAV), sent as a voice message. `failed` gets the text back. */
    fun reply(text: String, askId: String? = null, files: List<Uri> = emptyList(), voice: ByteArray? = null, failed: (String) -> Unit = {}) {
        val p = pairing.value ?: return
        val id = openTask.value ?: return
        if (text.isBlank() && files.isEmpty() && voice == null) return
        if (offline.value) { failed(text); return }
        sending.value = true
        viewModelScope.launch {
            try {
                val api = Api(p)
                val paths = files.map { upload(api, it) }
                val v = voice?.let { api.voice(it).id }
                api.reply(id, Attachments.compose(text, paths), askId = askId, voice = v)
                refreshNow()
            } catch (e: Exception) {
                error.value = e.message
                failed(text)
            } finally {
                sending.value = false
            }
        }
    }

    /** Saves one shared or picked file on the Taskdesk; its path goes into the message. */
    private suspend fun upload(api: Api, uri: Uri): String {
        val cr = ctx.contentResolver
        val name = runCatching {
            cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
        }.getOrNull() ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file"
        val bytes = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { cr.openInputStream(uri)?.use { it.readBytes() } }
            ?: throw IllegalStateException("Could not read $name.")
        if (bytes.size > MAX_UPLOAD) throw IllegalStateException("$name is larger than 50 MB.")
        return api.upload(bytes, name).path
    }

    /** Dictation: the recording as text for the reply box. */
    fun dictate(wav: ByteArray, done: (String) -> Unit) {
        val p = pairing.value ?: return
        viewModelScope.launch {
            try { done(Api(p).dictate(wav)) } catch (e: Exception) { error.value = e.message }
        }
    }

    /** The model of a task: a model of a provider, or Automatic (`provider` "auto"). */
    fun setModel(id: String, provider: String, model: String?) {
        val body: Map<String, Any?> = if (provider == "auto") mapOf("provider" to "auto") else mapOf("provider" to provider, "model" to model)
        action(id, "model", body) { toast.value = Toast("Model changed") }
    }

    fun loadModels() {
        val p = pairing.value ?: return
        viewModelScope.launch {
            runCatching { models.value = Api(p).models() }
            // Their names for the picker's headings.
            if (providers.value.isEmpty()) runCatching { providers.value = Api(p).providers() }
        }
    }

    fun loadMe() {
        val p = pairing.value ?: return
        viewModelScope.launch { runCatching { me.value = Api(p).me() } }
    }

    fun loadUsage() {
        val p = pairing.value ?: return
        viewModelScope.launch {
            runCatching { accounts.value = Api(p).accounts() }
            runCatching { providers.value = Api(p).providers() }
        }
    }

    fun setWorkingChip(on: Boolean) = setting { me.value = me.value?.copy(workingChip = it.setWorkingChip(on)) }
    fun setVoice(on: Boolean) = setting { me.value = me.value?.copy(voice = it.setVoice(on)) }
    private fun setting(block: suspend (Api) -> Unit) {
        val p = pairing.value ?: return
        viewModelScope.launch { try { block(Api(p)) } catch (e: Exception) { error.value = e.message } }
    }

    fun loadTodos() {
        val p = pairing.value ?: return
        viewModelScope.launch { try { todos.value = Api(p).todos() } catch (e: Exception) { error.value = e.message } }
    }

    private fun todoCall(block: suspend (Api) -> Unit) {
        val p = pairing.value ?: return
        viewModelScope.launch {
            try { val api = Api(p); block(api); todos.value = api.todos() } catch (e: Exception) { error.value = e.message }
        }
    }

    fun addTodo(text: String, notes: String?, group: String?, due: String?) {
        if (text.isBlank()) return
        todoCall { it.addTodo(buildMap { put("text", text.trim()); if (!notes.isNullOrBlank()) put("notes", notes.trim()); if (group != null) put("group", group); if (due != null) put("due", due) }) }
    }

    fun editTodo(id: String, text: String, notes: String?, group: String?, due: String?) =
        todoCall { it.editTodo(id, mapOf("text" to text.trim(), "notes" to notes?.trim().orEmpty(), "group" to group, "due" to due)) }

    fun setTodoDone(id: String, done: Boolean) = todoCall { it.editTodo(id, mapOf("done" to done)) }
    fun deleteTodo(id: String) = todoCall { it.deleteTodo(id) }

    /** Another app shared text or files (the share sheet): a new task with them. */
    fun share(s: Shared) { shared.value = s }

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
        val next = nextNeedsYou(id)
        // Settings › Behavior: the next task opens at once after Archive or a reminder.
        if (leave && autoNext.value && next != null) { toast.value = Toast(text, undo); open(next); return }
        toast.value = Toast(text, undo, next)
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

    /** The folders, places and models for a new task. */
    fun loadNewTask() {
        val p = pairing.value ?: return
        loadModels()
        viewModelScope.launch {
            runCatching { folders.value = Api(p).folders() }.onFailure { error.value = it.message }
            runCatching { places.value = Api(p).places() }
        }
    }

    /** Starts a task and opens it. `provider`/`model`: the picked model ("auto": Automatic; null: the default).
     *  `files`: attachments; `voice`: a recording as the task. */
    fun newTask(prompt: String, cwd: String, place: String?, provider: String? = null, model: String? = null, files: List<Uri> = emptyList(), voice: ByteArray? = null, done: () -> Unit) {
        val p = pairing.value ?: return
        if ((prompt.isBlank() && voice == null && files.isEmpty()) || cwd.isBlank()) return
        sending.value = true
        viewModelScope.launch {
            try {
                val api = Api(p)
                val paths = files.map { upload(api, it) }
                val v = voice?.let { api.voice(it).id }
                val t = api.newTask(Attachments.compose(prompt, paths), cwd, place, provider = provider, model = model, voice = v)
                shared.value = null
                done()
                open(t.id)
            } catch (e: Exception) {
                error.value = e.message
            } finally {
                sending.value = false
            }
        }
    }

    companion object {
        /** The phone listener's limit for one upload (server/mobile.ts UPLOAD_LIMIT). */
        const val MAX_UPLOAD = 50 * 1024 * 1024
    }
}
