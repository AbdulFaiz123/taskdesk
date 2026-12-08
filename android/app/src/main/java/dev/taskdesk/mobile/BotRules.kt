package dev.taskdesk.mobile

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The Bot sheet's words and checks (ios/Taskdesk/BotSheet.swift, API.swift `BotStats`). Pure, tested. */
object BotRules {
    /** A face as text: a drawn glyph ("g:<glyph>:<color>", web/BotFace.tsx) has none. */
    fun faceText(face: String): String = if (face.trim().startsWith("g:")) "" else face.trim()

    /** "<face> <name>", or just the name for a glyph face: a Bot's own title. */
    fun botTitle(face: String, name: String): String = listOf(faceText(face), name.trim()).filter { it.isNotEmpty() }.joinToString(" ")

    /** The color of a glyph face as ARGB (the web's FACE_COLORS); null: no color or not a glyph. */
    fun glyphColor(face: String): Long? = when (face.trim().split(':').getOrNull(2)) {
        "red" -> 0xFFD65A55; "orange" -> 0xFFD9784A; "yellow" -> 0xFFE5A840; "green" -> 0xFF669F4F
        "teal" -> 0xFF54998A; "blue" -> 0xFF5B8FD9; "purple" -> 0xFF7A67CC; "pink" -> 0xFFC25A85
        else -> null
    }

    /** The levels (web Bots.tsx, docs/bots.md): what a Bot may do without asking. */
    val LEVELS = listOf("Watch and tell", "Propose", "Merge on green", "Deploy")

    /** "$12", "$12.50"; whole amounts and $100+ without cents. */
    fun money(d: Double): String = if (d >= 100 || d == Math.rint(d)) "$" + Math.round(d) else "$" + String.format(Locale.ROOT, "%.2f", d)

    /** "$12 / $150 a month", "$12 this month", "no budget". */
    fun spendText(spent: Double, budget: Double): String = when {
        budget > 0 -> "${money(spent)} / ${money(budget)} a month"
        spent > 0 -> "${money(spent)} this month"
        else -> "no budget"
    }

    /** The budget field: empty = 0, a comma counts as a point; null = not a number. */
    fun budget(text: String): Double? {
        val t = text.trim()
        if (t.isEmpty()) return 0.0
        return t.replace(',', '.').toDoubleOrNull()?.takeIf { it >= 0 && !it.isNaN() && !it.isInfinite() }
    }

    /** The budget as the field shows it first: empty for none, else the amount without the "$". */
    fun budgetField(budget: Double): String = if (budget == 0.0) "" else money(budget).removePrefix("$")

    /** "09:30" today, else "Tue 09:30" (BotStats.when). */
    fun whenText(ms: Double, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): String {
        val t = Instant.ofEpochMilli(ms.toLong()).atZone(zone)
        val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate() == t.toLocalDate()
        return t.format(DateTimeFormatter.ofPattern(if (today) "HH:mm" else "EEE HH:mm", Locale.ENGLISH))
    }

    /** A cron line in a few words ("Every day 07:00", "Every 30 min"); anything unusual shows as it is (CronText). */
    fun cronWords(cron: String): String {
        val p = cron.trim().split(Regex("\\s+"))
        if (p.size != 5) return cron
        val (m, h, dom, mon) = p
        val dow = p[4]
        if (dom != "*" || mon != "*") return cron
        if (h == "*" && m.startsWith("*/")) m.removePrefix("*/").toIntOrNull()?.let { return "Every $it min" }
        if (h == "*") m.toIntOrNull()?.let { return "Every hour at :%02d".format(Locale.ROOT, it) }
        val mm = m.takeIf { s -> s.isNotEmpty() && s.all { it.isDigit() } }?.toIntOrNull() ?: return cron
        if (h.startsWith("*/")) h.removePrefix("*/").toIntOrNull()?.let { return "Every $it h at :%02d".format(Locale.ROOT, mm) }
        val parts = h.split(',')
        val hours = parts.mapNotNull { it.toIntOrNull() }
        if (hours.isEmpty() || hours.size != parts.size) return cron
        val times = hours.joinToString(", ") { "%02d:%02d".format(Locale.ROOT, it, mm) }
        return when (dow) {
            "*" -> "Every day $times"
            "1-5" -> "Weekdays $times"
            else -> {
                val names = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
                val d = dow.split(',')
                val days = d.mapNotNull { it.toIntOrNull() }
                if (days.isEmpty() || days.size != d.size || days.any { it !in 0..7 }) cron else days.joinToString(", ") { names[it] } + " $times"
            }
        }
    }

    /** What Save sends (task action `bot`), and the rename that keeps the title on the Bot's own "🤖 Name". */
    data class Edit(val face: String, val name: String, val job: String, val budget: String, val level: Int) {
        val budgetValue: Double? get() = budget(budget)
        val valid: Boolean get() = name.isNotBlank() && job.isNotBlank() && budgetValue != null
        fun changed(b: dev.taskdesk.mobile.api.BotStats.Info): Boolean =
            face != b.face || name.trim() != b.name || job.trim() != b.job || budgetValue != b.budget || level != b.level
        fun body(): Map<String, Any?> = mapOf("face" to face.trim(), "name" to name.trim(), "job" to job.trim(), "budget" to (budgetValue ?: 0.0), "level" to level)
        /** The new title when the old one was still "<face> <name>"; null: keep it. */
        fun title(old: String, b: dev.taskdesk.mobile.api.BotStats.Info): String? {
            val now = botTitle(face, name)
            return now.takeIf { old == botTitle(b.face, b.name) && it != old }
        }
    }
}
