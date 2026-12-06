package dev.taskdesk.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class RecommendedTest {
    @Test fun stripsTheSuffixAndTags() {
        assertEquals("EU (Frankfurt)" to true, recommended("EU (Frankfurt) (Recommended)"))
        assertEquals("Send" to true, recommended("Send (recommended)"))
        assertEquals("Check the trash" to true, recommended("Check the trash · recommended"))
        assertEquals("Send" to true, recommended("Send [Recommended]"))
    }

    @Test fun leavesOtherLabelsAlone() {
        assertEquals("US (Virginia)" to false, recommended("US (Virginia)"))
        assertEquals("Recommended reading list" to false, recommended("Recommended reading list"))
    }
}
