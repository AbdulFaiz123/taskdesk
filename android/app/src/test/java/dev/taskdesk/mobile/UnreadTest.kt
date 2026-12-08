package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.TaskItem
import org.junit.Assert.assertEquals
import org.junit.Test

/** Unread rules, as web/unread.test.ts. */
class UnreadTest {
    private val later = Unread.FROM + 1000
    private fun t(seen: Map<String, Double>? = null, viewAt: Double = later, status: String = "input", busy: Boolean = false) =
        TaskItem("a", status = status, busy = busy, viewAt = viewAt, seen = seen)

    @Test fun rules() {
        assertEquals(true, Unread.isUnread(t(), ""))
        assertEquals(false, Unread.isUnread(t(viewAt = Unread.FROM - 1), ""))
        assertEquals(false, Unread.isUnread(t(seen = mapOf("" to later + 1)), ""))
        assertEquals(true, Unread.isUnread(t(seen = mapOf("" to -1.0), viewAt = 0.0), ""))
        assertEquals(true, Unread.isUnread(t(busy = true), ""))
        assertEquals(false, Unread.isUnread(t(status = "archived"), ""))
    }
}
