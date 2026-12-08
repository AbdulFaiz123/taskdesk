package dev.taskdesk.mobile

/**
 * Reply quotes (web/quote.ts): a message that answers an earlier one starts with
 *
 *   [Replying to the agent's message]
 *   > first line of that message
 *
 *   The person's own text
 *
 * The chat shows the quote as a block above the text. Pure; QuoteTest runs every case of web/quote.cases.json, the
 * same cases the web and the iPhone run: change them together.
 */
object Quote {
    /** `who`: "the agent's message", "my message", "Alice's message"; `excerpt`: the quoted lines. */
    data class Of(val who: String, val excerpt: String)
    data class Split(val quote: Of?, val body: String)

    const val LINES = 4
    const val CHARS = 280
    private const val ATTACHED = "Attached files (open them with the Read tool):"
    private val HEAD = Regex("""^\[Replying to ([^\]\n]{1,80})]\n((?:>[^\n]*(?:\n|\z))+)\n?""")

    /** A message's quote and the rest of its text; `quote` is null when it answers no earlier message. */
    fun split(text: String): Split {
        val m = HEAD.find(text) ?: return Split(null, text)
        if (m.range.first != 0) return Split(null, text)
        val excerpt = m.groupValues[2].removeSuffix("\n").split("\n").joinToString("\n") { it.replaceFirst(Regex("^> ?"), "") }
        return Split(Of(m.groupValues[1], excerpt), text.substring(m.value.length))
    }

    /** The quote block's head (the web's `QuoteBlock`): "Agent", "You" or the person's name. */
    fun whoLabel(who: String): String = when (who) {
        "the agent's message" -> "Agent"
        "my message" -> "You"
        else -> who.removeSuffix("'s message")
    }

    /** The text without the attached files' list (its header and "- path" lines); a voice message's transcript comes after it. */
    private fun withoutFiles(text: String): String {
        val i = text.indexOf(ATTACHED)
        if (i < 0) return text
        val rest = text.substring(i + ATTACHED.length).split("\n")
        var n = 1
        while (n < rest.size && rest[n].startsWith("- ")) n++
        return text.substring(0, i) + rest.drop(n).joinToString("\n")
    }

    /** The short quote of a message's text: its first lines, without code fences, the file list or an older quote. */
    fun excerptOf(text: String): String {
        val own = split(withoutFiles(text)).body.trim()
        val lines = own.split("\n").map { it.replace(Regex("\\s+"), " ").trim() }.filter { it.isNotEmpty() && !it.startsWith("```") }
        var out = lines.take(LINES).joinToString("\n")
        var cut = lines.size > LINES
        if (out.length > CHARS) {
            out = out.substring(0, CHARS).replace(Regex("\\s+\\S*\\z"), "")
            cut = true
        }
        return if (cut) "${out.trimEnd()} …" else out
    }
}
