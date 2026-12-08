package dev.taskdesk.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PanesTest {
    @Test
    fun aPhoneOpensThePreviewFullScreen() {
        assertNull(Panes.of(411))
        assertNull(Panes.of(599))
    }

    @Test
    fun aHingeSplitsAtTheHinge() {
        // Two screens of 540 dp with a 34 dp hinge between them.
        assertEquals(Panes.Split(chat = 540, gap = 34), Panes.of(1114, 540..574))
        // A book-like fold on a narrow window still splits there.
        assertEquals(Panes.Split(chat = 290, gap = 0), Panes.of(580, 290..290))
        // A fold outside the window does not count.
        assertEquals(Panes.Split(chat = 350, gap = 0), Panes.of(700, 0..0))
    }

    @Test
    fun aWideWindowGoesSideBySide() {
        assertEquals(Panes.Split(chat = 336, gap = 0), Panes.of(673))
        assertEquals(Panes.Split(chat = 480, gap = 0), Panes.of(1200))
        assertEquals(Panes.Split(chat = 360, gap = 0), Panes.of(840))
    }
}
