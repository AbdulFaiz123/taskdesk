package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.TaskItem

/** Which tasks have news the person has not seen: web/unread.ts written again here (the iPhone's Unread.swift). `who` is the person id ("" in single-user mode). */
object Unread {
    /** Tasks whose news is older than this were read before the feature existed (2026-12-08 15:00 UTC). */
    const val FROM = 1_796_742_000_000.0

    fun isUnread(t: TaskItem, who: String): Boolean {
        if (t.status == "archived") return false
        val seen = t.seen?.get(who)
        if (seen == -1.0) return true
        return (t.viewAt ?: t.updatedAt) > (seen ?: FROM)
    }
}
