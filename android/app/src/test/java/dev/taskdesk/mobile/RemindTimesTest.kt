package dev.taskdesk.mobile

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

class RemindTimesTest {
    private val zone = ZoneId.of("Europe/Berlin")
    private fun ms(y: Int, mo: Int, d: Int, h: Int, mi: Int = 0) = ZonedDateTime.of(y, mo, d, h, mi, 0, 0, zone).toInstant().toEpochMilli()

    @Test fun presets() {
        val now = ms(2026, 12, 4, 15, 30) // a Friday
        val p = RemindTimes.presets(now, zone)
        assertEquals(listOf("In 1 hour", "In 3 hours", "Tomorrow 9:00", "Monday 9:00"), p.map { it.label })
        assertEquals(ms(2026, 12, 4, 16, 30), p[0].at)
        assertEquals(ms(2026, 12, 5, 9), p[2].at)
        assertEquals(ms(2026, 12, 7, 9), p[3].at)
    }

    @Test fun text() {
        val now = ms(2026, 12, 4, 15, 30)
        assertEquals("18:30", RemindTimes.text(ms(2026, 12, 4, 18, 30), now, zone))
        assertEquals("tomorrow 9:00", RemindTimes.text(ms(2026, 12, 5, 9), now, zone))
        assertEquals("Mon 9:00", RemindTimes.text(ms(2026, 12, 7, 9), now, zone))
        assertEquals("24 Dec 9:00", RemindTimes.text(ms(2026, 12, 24, 9), now, zone))
    }
}
