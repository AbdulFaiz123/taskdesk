package dev.taskdesk.mobile

import dev.taskdesk.mobile.ui.Md
import dev.taskdesk.mobile.ui.MdBlock
import org.junit.Assert.assertEquals
import org.junit.Test

class MarkdownTest {
    @Test
    fun blocks() {
        val b = Md.blocks("Hello **there**\nsecond line\n\n```ts\nconst a = 1;\n```\nafter")
        assertEquals(listOf(MdBlock.Text("Hello **there**\nsecond line"), MdBlock.Code("const a = 1;"), MdBlock.Text("after")), b)
    }
}
