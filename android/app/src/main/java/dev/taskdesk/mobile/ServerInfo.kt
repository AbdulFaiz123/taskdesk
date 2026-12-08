package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ServerUpdate
import dev.taskdesk.mobile.api.VersionInfo

/**
 * The server's state in a few words: web/serverinfo.ts, the same cases (web/serverinfo.cases.json) run by
 * ServerInfoTest here and the iPhone's ServerInfoTests. Change them together.
 */
object ServerInfo {
    /** `tone`: ok | now | warn. */
    data class Label(val text: String, val tone: String)

    fun updateLabel(s: ServerUpdate?): Label? {
        if (s == null) return null
        if (!s.installed) return Label("Not set up", "warn")
        if (s.pending == true) return Label("Starting…", "now")
        return when (s.state) {
            "updating" -> Label("Updating…", "now")
            "waiting" -> Label("New version waits", "now")
            "failed" -> Label("Last update failed", "warn")
            "off" -> Label("Paused", "warn")
            else -> Label("Up to date", "ok")
        }
    }

    fun behindLabel(commits: Int?): String? {
        val n = commits ?: 0
        if (n <= 0) return null
        return "$n ${if (n == 1) "change" else "changes"} behind"
    }

    fun summary(offline: Boolean, update: ServerUpdate?, behind: VersionInfo.Behind?): String {
        if (offline) return "Offline"
        val u = updateLabel(update)
        if (u != null && u.text !in setOf("Up to date", "Not set up", "Paused")) return u.text
        if (behind?.stale == true) return behindLabel(behind.commits) ?: "Connected"
        return "Connected"
    }

    fun connectionWord(mesh: Boolean): String = if (mesh) "Taskdesk network" else "Tailscale"

    /** The channel's name, as the web's channelName (web/care.ts); `trunk` is edge's old name. */
    fun channelName(c: String?): String = when (c) {
        "beta" -> "Beta"
        "edge", "trunk" -> "Edge"
        else -> "Stable"
    }

    /** The channels with their help, as the web's CHANNEL_CHOICES (web/care.ts). */
    val channels = listOf(
        Triple("stable", "Stable", "Releases only, the safest choice"),
        Triple("beta", "Beta", "Tested builds a few days before stable"),
        Triple("edge", "Edge", "Every change as it is merged, for the people who build Taskdesk"),
    )
}
