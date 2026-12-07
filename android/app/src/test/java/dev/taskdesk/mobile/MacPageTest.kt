package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.json
import dev.taskdesk.mobile.vault.MacPage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** GET /api/mac: computers that wait for the person's OK and refused ones (server/routes/mac.ts). */
class MacPageTest {
    @Test
    fun decodesWaitingAndRefused() {
        val m = json.decodeFromString(MacPage.serializer(), """
            {"side":"server","paired":{"name":"Laptop"},"online":true,"auto":{"on":false},"future":1,
             "pendingList":[{"id":"a1","name":"PC","hostName":"desk-pc","platform":"windows","at":1}],
             "refused":[{"id":"b2","name":"Old laptop","at":2}]}
        """.trimIndent())
        assertEquals("desk-pc", m.pendingList.single().label)
        assertEquals("a1", m.pendingList.single().id)
        assertEquals("Old laptop", m.refused.single().label)
    }

    @Test
    fun olderServerHasNoLists() {
        val m = json.decodeFromString(MacPage.serializer(), """{"side":"server"}""")
        assertTrue(m.pendingList.isEmpty() && m.refused.isEmpty())
    }
}
