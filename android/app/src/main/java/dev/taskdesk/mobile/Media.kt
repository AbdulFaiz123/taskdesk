package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent

/** Images and videos in the chat, like `Media` in ios/Taskdesk/TaskDetailView.swift. Pure, tested. */
object Media {
    private val EXTS = setOf("mp4", "webm", "mov", "png", "jpg", "jpeg", "gif", "webp")
    private val VIDEO = setOf("mp4", "webm", "mov")

    private fun ext(p: String) = p.substringAfterLast('/').substringAfterLast('.', "").lowercase()
    fun isMedia(p: String) = ext(p) in EXTS
    fun isVideo(p: String) = ext(p) in VIDEO

    /** The card's media plus file:// links to an image or a video (as on the computer). */
    fun of(e: ChatEvent): List<String> {
        val fromLinks = e.links.orEmpty().map { it.url }.filter { it.startsWith("file://") && isMedia(it) }
            .map { java.net.URLDecoder.decode(it.removePrefix("file://").replace("+", "%2B"), "UTF-8") }
        return (e.media.orEmpty() + fromLinks).distinct()
    }
}

/** The file list a composer appends to a message ("Attached files …"), the same text as web/Attach.tsx. Pure, tested. */
object Attachments {
    const val MARKER = "Attached files (open them with the Read tool):"

    /** The message with the saved files' paths after it. */
    fun compose(text: String, paths: List<String>): String =
        if (paths.isEmpty()) text.trim() else "$text\n\n$MARKER\n${paths.joinToString("\n") { "- $it" }}".trim()

    /** The typed part and the files of a message. */
    fun split(text: String): Pair<String, List<String>> {
        val at = text.indexOf(MARKER)
        if (at < 0) return text to emptyList()
        val files = text.substring(at + MARKER.length).lines().map { it.trim().removePrefix("- ").trim() }.filter { it.isNotEmpty() }
        return text.substring(0, at).trim() to files
    }
}
