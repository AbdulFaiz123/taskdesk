package dev.taskdesk.mobile

import android.content.Context
import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.api.json
import kotlinx.serialization.builtins.ListSerializer
import java.io.File

/**
 * The last task list and the chats opened lately, kept in the app's own files (never backed up), so the app opens on
 * them at once and shows them while the Taskdesk is out of reach (view only). Like the iPhone's chat cache.
 */
class ChatCache(ctx: Context) {
    private val dir = File(ctx.filesDir, "cache").apply { mkdirs() }

    fun tasks(): List<TaskItem> = read("tasks.json") { json.decodeFromString(ListSerializer(TaskItem.serializer()), it) }.orEmpty()
    fun saveTasks(list: List<TaskItem>) = write("tasks.json", json.encodeToString(ListSerializer(TaskItem.serializer()), list))

    fun events(id: String): List<ChatEvent> = read(name(id)) { json.decodeFromString(ListSerializer(ChatEvent.serializer()), it) }.orEmpty()
    fun saveEvents(id: String, list: List<ChatEvent>) {
        write(name(id), json.encodeToString(ListSerializer(ChatEvent.serializer()), list.takeLast(KEEP_EVENTS)))
        // Only the newest chats stay.
        dir.listFiles { f -> f.name.startsWith("chat-") }?.sortedByDescending { it.lastModified() }?.drop(KEEP_CHATS)?.forEach { it.delete() }
    }

    fun clear() { dir.listFiles()?.forEach { it.delete() } }

    private fun name(id: String) = "chat-" + id.filter { it.isLetterOrDigit() || it == '-' } + ".json"
    private fun <T> read(name: String, parse: (String) -> T): T? = runCatching { File(dir, name).takeIf { it.exists() }?.readText()?.let(parse) }.getOrNull()
    private fun write(name: String, text: String) {
        runCatching { val tmp = File(dir, "$name.tmp"); tmp.writeText(text); tmp.renameTo(File(dir, name)) }
    }

    companion object {
        const val KEEP_CHATS = 30
        const val KEEP_EVENTS = 400
    }
}
