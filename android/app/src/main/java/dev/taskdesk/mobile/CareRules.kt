package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.CareFailure
import dev.taskdesk.mobile.api.CareStatus
import kotlin.math.roundToInt

/**
 * Settings › Care's words: web/care.ts, the same cases (web/care.cases.json) run by CareTest here, web/care.test.ts and
 * the iPhone's CareTests. Change them together.
 */
object CareRules {
    /** `tone`: ok | now | warn | muted. */
    data class Label(val text: String, val tone: String)
    data class Line(val text: String, val warn: Boolean)

    /** id, label, tip; the web's REPORT_CHOICES. */
    val reports: List<Triple<String, String, String>> = listOf(
        Triple("issue", "Issue", "A GitHub issue for each problem in Taskdesk itself, masked, after a search for the same one (default)"),
        Triple("issue+pr", "Issue and fix", "Also a pull request with the fix and a test from a fork or a worktree; never merged by itself"),
        Triple("off", "Off", "Nothing leaves by itself; Report a bug still works"),
    )

    fun kindLabel(k: String): String = when (k) {
        "run-failed" -> "Run failed"
        "gate-error" -> "Gate failed"
        "gate-timeout" -> "Gate too slow"
        "paused" -> "Job paused"
        "stuck" -> "Bot stuck"
        "turn-error" -> "Error"
        else -> k
    }

    /** The one-word state of a failure: fixed, repairing, reported, open. */
    fun failureState(f: CareFailure): Label = when {
        f.fixedAt != null && f.fixedAt != 0.0 -> Label(if (f.report != null) "Fixed · reported" else "Fixed", "ok")
        f.repair?.state == "started" -> Label("Repairing", "now")
        f.repair?.state == "queued" -> Label("Repair waits", "now")
        f.report != null -> Label("Reported", "muted")
        else -> Label("Open", "warn")
    }

    /** The update line: up to date, behind, failed or off (a server or a single computer). */
    fun updateLine(u: CareStatus.Update): Line {
        val server = u.mode == "server"
        if (server && u.installed == false) return Line("Not set up on this server (one root command, see General)", true)
        if (u.state == "failed") return Line("The last update failed" + (u.message?.takeIf { it.isNotEmpty() }?.let { ": $it" } ?: ""), true)
        if (server && u.auto == false) return Line("Automatic updates are off", true)
        val b = u.version?.behind
        if (b != null && b.commits > 0) {
            return Line("${b.commits} change${if (b.commits == 1) "" else "s"} behind" + (if (server) "" else "; this computer updates within 5 minutes"), b.stale == true)
        }
        if (server && !u.channel.isNullOrEmpty()) return Line("Up to date · automatic · ${ServerInfo.channelName(u.channel).lowercase()}", false)
        return Line("Up to date · automatic", false)
    }

    /** What the last nightly care run did, in one line. `now` in milliseconds. */
    fun nightlyLine(n: CareStatus.Nightly, now: Double = System.currentTimeMillis().toDouble()): String {
        if (!n.available) return n.why ?: "Not on this install"
        if (!n.on) return "Off"
        fun whenOf(t: Double): String {
            val h = ((now - t) / 3_600_000).roundToInt()
            return if (h < 1) "less than an hour ago" else if (h < 48) "$h h ago" else "${(h / 24.0).roundToInt()} days ago"
        }
        if (!n.summary.isNullOrEmpty() && n.summaryAt != null && n.summaryAt != 0.0) return "${whenOf(n.summaryAt)}: ${n.summary}"
        if (n.lastRunAt != null && n.lastRunAt != 0.0) return whenOf(n.lastRunAt) + (n.last?.takeIf { it.isNotEmpty() }?.let { ": $it" } ?: "")
        return "Not run yet; every night at 03:30"
    }
}
