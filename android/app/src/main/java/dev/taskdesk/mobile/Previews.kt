package dev.taskdesk.mobile

import java.net.URI

/**
 * The pages an agent opened "in the preview next to the chat" (`ui` open_artifact), kept on the task as `previews`
 * (server/store.ts `addPreview`, newest first, at most 8). The desktop app shows them next to the chat
 * (web/Previews.tsx, web/previews.ts); the phone opens them full screen. Pure, tested in PreviewsTest.
 */
object Previews {
    enum class Kind {
        /** `/preview/<token>/…`: the task's own files, served by Taskdesk (server/preview.ts), also on the phone listener. */
        TASK_FILE,
        /** A page the phone can load itself: a tailnet page, claude.ai, any other http(s) address. */
        WEB,
        /** localhost / 127.0.0.1: it runs on the person's computer, out of the phone's reach. */
        ON_COMPUTER,
        /** Anything else (file:, a broken address). */
        NONE,
    }

    private val LOCAL = Regex("""^https?://(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(/|$|\?|#)""", RegexOption.IGNORE_CASE)

    fun kindOf(url: String): Kind = when {
        url.startsWith("/preview/") -> Kind.TASK_FILE
        LOCAL.containsMatchIn(url) -> Kind.ON_COMPUTER
        Regex("^https?://[^/\\s]+", RegexOption.IGNORE_CASE).containsMatchIn(url) -> Kind.WEB
        else -> Kind.NONE
    }

    /** What the preview says for a task's file while the phone reaches the server over the Taskdesk network. */
    const val VIA_NETWORK = "This page comes over the Taskdesk network, which the page view cannot use yet. Open it on your computer."

    /**
     * The address the WebView loads: a task's file against the phone listener's base (`http://100.x.y.z:5272`; it
     * serves `/preview/` without the bearer token, which a WebView could not add to the page's own requests), a web
     * page as it is, nothing for a page on the computer.
     */
    fun resolve(url: String, base: String, mesh: Boolean = false): String? = when (kindOf(url)) {
        // Over the Taskdesk network every request needs the node's per-start secret (MeshNode.HEADER), which a
        // WebView cannot add to the page's own requests: the preview says so instead (VIA_NETWORK).
        Kind.TASK_FILE -> if (mesh) null else base.trimEnd('/') + url
        Kind.WEB -> url
        else -> null
    }

    /** Where the page is, short: the file's name of a task's file, else the host (with a port). */
    fun whereOf(url: String): String {
        if (kindOf(url) == Kind.TASK_FILE) {
            val path = url.substringBefore('?').substringBefore('#').trimEnd('/')
            return java.net.URLDecoder.decode(path.substringAfterLast('/').replace("+", "%2B"), "UTF-8")
        }
        val u = runCatching { URI(url) }.getOrNull() ?: return url
        val host = u.host ?: return url
        return if (u.port > 0) "$host:${u.port}" else host
    }

    /** What a row says (web/previews.ts `previewName`): the agent's label, else where the page is with its path. */
    fun nameOf(url: String, label: String): String {
        if (label.isNotBlank()) return label.trim()
        if (kindOf(url) == Kind.TASK_FILE) return whereOf(url)
        val u = runCatching { URI(url) }.getOrNull() ?: return url
        val host = u.host ?: return url
        val path = u.rawPath.orEmpty()
        return host.substringBefore('.') + (if (u.port > 0) ":${u.port}" else "") + (if (path == "/" || path.isEmpty()) "" else path)
    }

    /** How long ago (web/previews.ts `previewAgo`): now, 5 min, 2 h, 3 d. */
    fun ago(at: Double, now: Double): String {
        val m = Math.round((now - at) / 60_000.0)
        if (m < 1) return "now"
        if (m < 60) return "$m min"
        val h = Math.round(m / 60.0)
        return if (h < 24) "$h h" else "${Math.round(h / 24.0)} d"
    }

    /** True when the page shown is not the one the agent opened any more (the start page button then shows). */
    fun away(current: String?, start: String): Boolean {
        if (current.isNullOrBlank()) return false
        fun norm(s: String) = s.substringBefore('#').trimEnd('/')
        return norm(current) != norm(start)
    }
}

/**
 * Elements the person picked in the desktop app's preview (web/picker.ts `pickBlock`): the block the agent reads after
 * the person's text. The chat shows a short list instead (web/Chat.tsx `PickedList`). A port of `splitPicks`, tested
 * against web/picker.cases.json (PicksTest), like the iPhone.
 */
object Picks {
    const val HEAD = "Elements picked in the preview (each one's screenshot is the image named):"
    private const val ATTACHED = "Attached files (open them with the Read tool):"

    /** One picked element: its screenshot's image number (0: none), its first line, where it is written, selector, page. */
    data class Shown(val n: Int, val what: String, val source: String, val selector: String, val url: String)

    private val HEAD_LINE = Regex("""^- (?:\[image #(\d+)\]|element): (.*)$""")
    private val DETAIL = Regex("""^ {2}(\w+): (.*)$""")
    private val FRAMEWORK = Regex("^(react|vue|svelte|angular)$")
    private val SOURCE = Regex(""" · (?:written )?at (\S+)""")

    /** The message's text without the block, and the elements in it. */
    fun split(text: String): Pair<String, List<Shown>> {
        val i = text.indexOf("\n$HEAD\n")
        val at = if (i >= 0) i + 1 else if (text.startsWith("$HEAD\n")) 0 else -1
        if (at < 0) return text to emptyList()
        val rest = text.substring(at + HEAD.length + 1)
        val end = rest.indexOf("\n\n$ATTACHED")
        val block = if (end >= 0) rest.substring(0, end) else rest
        val after = if (end >= 0) rest.substring(end) else ""
        data class M(val n: Int, val what: String, var source: String = "", var selector: String = "", var url: String = "")
        val picks = mutableListOf<M>()
        for (line in block.split('\n')) {
            val head = HEAD_LINE.find(line)
            if (head != null) {
                picks += M(head.groupValues[1].toIntOrNull() ?: 0, head.groupValues[2])
                continue
            }
            val last = picks.lastOrNull() ?: continue
            val kv = DETAIL.find(line) ?: continue
            val (key, value) = kv.destructured
            when {
                key == "selector" -> last.selector = value
                key == "page" -> last.url = value.split(" · ").last()
                FRAMEWORK.matches(key) -> last.source = SOURCE.find(value)?.groupValues?.get(1) ?: ""
            }
        }
        val body = (text.substring(0, at).trimEnd('\n') + after).trim()
        return body to picks.map { Shown(it.n, it.what, it.source, it.selector, it.url) }
    }
}
