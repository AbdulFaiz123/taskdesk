package dev.taskdesk.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Markdown blocks the chat draws: paragraphs (with headings and list items as lines) and fenced code. */
sealed interface MdBlock {
    data class Text(val text: String) : MdBlock
    data class Code(val code: String) : MdBlock
}

object Md {
    fun blocks(src: String): List<MdBlock> {
        val out = mutableListOf<MdBlock>()
        val para = StringBuilder()
        var code: StringBuilder? = null
        fun flush() { if (para.isNotBlank()) out += MdBlock.Text(para.toString().trim('\n')); para.clear() }
        for (line in src.replace("\r\n", "\n").split('\n')) {
            if (line.trimStart().startsWith("```")) {
                if (code == null) { flush(); code = StringBuilder() } else { out += MdBlock.Code(code.toString().trimEnd('\n')); code = null }
                continue
            }
            if (code != null) { code.append(line).append('\n'); continue }
            if (line.isBlank()) flush() else para.append(line).append('\n')
        }
        code?.let { out += MdBlock.Code(it.toString().trimEnd('\n')) }
        flush()
        return out
    }

    private val INLINE = Regex("""\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)]\((https?://[^)\s]+)\)|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?!\w)""")

    /** Inline marks: **bold**, *italic*, `code`, [links](https://…); headings bold, "- " items as "• ". */
    fun inline(text: String, linkColor: androidx.compose.ui.graphics.Color): AnnotatedString = buildAnnotatedString {
        text.split('\n').forEachIndexed { i, raw ->
            if (i > 0) append('\n')
            var line = raw
            val heading = Regex("^#{1,6}\\s+").find(line)
            if (heading != null) line = line.substring(heading.value.length)
            Regex("^(\\s*)[-*]\\s+").find(line)?.let { line = it.groupValues[1] + "• " + line.substring(it.value.length) }
            val start = length
            var at = 0
            for (m in INLINE.findAll(line)) {
                append(line.substring(at, m.range.first))
                val (b, c, label, url, it2) = m.destructured
                when {
                    b.isNotEmpty() -> withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(b) }
                    c.isNotEmpty() -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace, fontSize = 13.sp)) { append(c) }
                    url.isNotEmpty() -> withLink(LinkAnnotation.Url(url, TextLinkStyles(SpanStyle(color = linkColor, textDecoration = TextDecoration.Underline)))) { append(label) }
                    else -> withStyle(SpanStyle(fontStyle = androidx.compose.ui.text.font.FontStyle.Italic)) { append(it2) }
                }
                at = m.range.last + 1
            }
            append(line.substring(at))
            if (heading != null) addStyle(SpanStyle(fontWeight = FontWeight.SemiBold), start, length)
        }
    }
}

@Composable
fun Markdown(text: String, modifier: Modifier = Modifier, muted: Boolean = false) {
    val p = LocalPalette.current
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (b in Md.blocks(text)) when (b) {
            is MdBlock.Text -> Text(Md.inline(b.text, p.info), style = if (muted) MaterialTheme.typography.bodyMedium else MaterialTheme.typography.bodyLarge, color = if (muted) p.inkMuted else p.ink)
            is MdBlock.Code -> Text(
                b.code,
                fontFamily = FontFamily.Monospace,
                fontSize = 12.sp,
                color = p.ink,
                modifier = Modifier.fillMaxWidth().background(p.bubble, RoundedCornerShape(8.dp)).horizontalScroll(rememberScrollState()).padding(10.dp),
            )
        }
    }
}
