package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.TaskItem

/**
 * The list without the archive and the archive's pages (server/tasklist.ts): the same merge rules as the web
 * (web/tasksync.ts) and the iPhone (Store.mergeLoaded / mergeSome). Pure, tested in TaskListMergeTest.
 */
object TaskListMerge {
    /** The loaded list replaces the one the app has; archived tasks it loaded in pages stay, unless the list has them. */
    fun loaded(have: List<TaskItem>, loaded: List<TaskItem>): List<TaskItem> {
        val ids = loaded.mapTo(HashSet()) { it.id }
        return loaded + have.filter { it.status == "archived" && it.id !in ids }
    }

    /** Tasks loaded on their own (a page of the archive): added, or in place of an older copy. */
    fun some(have: List<TaskItem>, got: List<TaskItem>): List<TaskItem> {
        if (got.isEmpty()) return have
        val byId = LinkedHashMap<String, TaskItem>().apply { got.forEach { putIfAbsent(it.id, it) } }
        val out = have.map { t -> byId.remove(t.id)?.let { g -> if (g.updatedAt >= t.updatedAt) g else t } ?: t }
        return out + byId.values
    }
}
