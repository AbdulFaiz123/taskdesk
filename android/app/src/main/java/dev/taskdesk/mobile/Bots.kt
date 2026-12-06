package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.BotStats

/** The Bots section's groups (ios/Taskdesk/TaskListView.swift `botGroups`). Pure, tested. */
object Bots {
    private fun company(b: BotStats) = b.bot.company.orEmpty().trim()
    private fun personal(b: BotStats) = company(b).lowercase() == "personal"
    private fun assistant(b: BotStats) = b.channel == "whatsapp"

    /** Personal (the assistant and Bots of the company "Personal"), the companies A-Z, then Other; one unnamed group while
     *  no Bot has a company. */
    fun groups(bots: List<BotStats>): List<Pair<String, List<BotStats>>> {
        if (bots.isEmpty()) return emptyList()
        val plain = bots.filterNot(::assistant)
        val names = plain.filterNot(::personal).map(::company).filter { it.isNotEmpty() }.distinct().sortedBy { it.lowercase() }
        if (names.isEmpty() && plain.none(::personal)) return listOf("" to bots)
        val out = mutableListOf("Personal" to (bots.filter(::assistant) + plain.filter(::personal)))
        names.forEach { n -> out += n to plain.filter { company(it) == n } }
        out += "Other" to plain.filter { company(it).isEmpty() }
        return out.filter { it.second.isNotEmpty() }
    }

    /** The Bot's state in one line. */
    fun state(b: BotStats, now: Double = System.currentTimeMillis().toDouble()): String = when {
        b.needsYou -> "Needs you"
        b.stuck != null -> "Stuck: " + b.stuck.why
        b.working -> "Working"
        b.nextWake != null && b.nextWake > now -> "Next wake " + RemindTimes.text(b.nextWake.toLong())
        else -> "Idle"
    }
}
