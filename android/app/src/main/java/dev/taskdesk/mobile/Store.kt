package dev.taskdesk.mobile

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.api.ChatEvent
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

    fun reply(text: String) {
        val p = pairing.value ?: return
        val id = openTask.value ?: return
        if (text.isBlank()) return
        sending.value = true
        viewModelScope.launch {
            try {
                Api(p).reply(id, text.trim())
                refreshNow()
            } catch (e: Exception) {
                error.value = e.message
            } finally {
                sending.value = false
            }
        }
    }
}
