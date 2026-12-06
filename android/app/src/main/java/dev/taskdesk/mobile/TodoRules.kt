package dev.taskdesk.mobile

import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

/**
 * The to-do list's rules (web/todos.ts, ios/Taskdesk/Todos.swift `TodoRules`): a due day without a time is due at 9:00;
 * the list is grouped Overdue, Today, Next 7 days, Later, No date. Pure, tested.
 */
object TodoRules {
    enum class Tone { OVERDUE, TODAY, SOON, LATER }
    val BUCKETS = listOf("Overdue", "Today", "Next 7 days", "Later", "No date")
    private val DUE = Regex("""^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$""")

    fun hasTime(due: String) = due.contains('T')

    fun date(due: String): LocalDateTime? {
        val m = DUE.matchEntire(due.trim()) ?: return null
        val (y, mo, d) = m.destructured
        val h = m.groupValues[4].ifEmpty { "9" }.toInt()
        val mi = m.groupValues[5].ifEmpty { "0" }.toInt()
        return runCatching { LocalDateTime.of(y.toInt(), mo.toInt(), d.toInt(), h, mi) }.getOrNull()
    }

    fun label(due: String, now: LocalDateTime = LocalDateTime.now()): Pair<String, Tone> {
        val d = date(due) ?: return due to Tone.LATER
        val days = ChronoUnit.DAYS.between(now.toLocalDate(), d.toLocalDate()).toInt()
        val time = if (hasTime(due)) " " + d.format(DateTimeFormatter.ofPattern("HH:mm")) else ""
        val overdue = if (hasTime(due)) d.isBefore(now) else days < 0
        if (overdue) {
            if (days < 0) return (if (days == -1) "Yesterday$time" else "${-days} days overdue") to Tone.OVERDUE
            return "Today$time" to Tone.OVERDUE
        }
        if (days == 0) return "Today$time" to Tone.TODAY
        if (days == 1) return "Tomorrow$time" to Tone.SOON
        if (days < 7) return d.format(DateTimeFormatter.ofPattern("EEE", Locale.ENGLISH)) + time to (if (days <= 3) Tone.SOON else Tone.LATER)
        val pattern = if (d.year == now.year) "d MMM" else "d MMM yyyy"
        return d.format(DateTimeFormatter.ofPattern(pattern, Locale.ENGLISH)) + time to Tone.LATER
    }

    fun bucket(due: String?, now: LocalDateTime = LocalDateTime.now()): String {
        val d = due?.let(::date) ?: return "No date"
        return when (label(due, now).second) {
            Tone.OVERDUE -> "Overdue"
            Tone.TODAY -> "Today"
            else -> if (ChronoUnit.SECONDS.between(now, d) < 7 * 86_400) "Next 7 days" else "Later"
        }
    }

    fun dayString(d: LocalDate): String = d.toString()

    /** One row: an own to-do (`ownId`) or an open to-do of a done card (`taskId` + `index`). */
    data class Entry(val key: String, val text: String, val notes: String?, val due: String?, val group: String?, val at: Double, val ownId: String?, val taskId: String?, val index: Int?, val taskTitle: String?, val agentTask: String? = null)

    /** Open to-dos, own and from done cards, earliest due first; the ones without a date after them, newest first. */
    fun entries(own: List<dev.taskdesk.mobile.api.OwnTodo>, tasks: List<dev.taskdesk.mobile.api.TaskItem>, me: String?): List<Entry> {
        val out = own.filter { it.done != true }.map { t ->
            Entry("own:${t.id}", t.text, t.notes, t.due, t.group, t.at, t.id, t.taskId, null, t.taskId?.let { id -> tasks.firstOrNull { it.id == id }?.title }, t.agentTask)
        }.toMutableList()
        for (t in tasks) {
            if (me != null && t.owner != null && t.owner != me) continue
            for (td in t.openTodos.orEmpty()) out += Entry("${t.id}#${td.i}", td.text, null, td.due, td.group, t.updatedAt, null, t.id, td.i, t.title, td.agentTask)
        }
        return out.sortedWith { a, b ->
            val x = a.due?.let(::date)
            val y = b.due?.let(::date)
            when {
                x != null && y != null -> if (x == y) b.at.compareTo(a.at) else x.compareTo(y)
                x != null -> -1
                y != null -> 1
                else -> b.at.compareTo(a.at)
            }
        }
    }
}
