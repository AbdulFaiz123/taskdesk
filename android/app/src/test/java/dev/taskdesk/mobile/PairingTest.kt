package dev.taskdesk.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PairingTest {
    private val token = "a".repeat(40)

    @Test
    fun tailnetOnly() {
        assertTrue(Pairing.isTailnet("100.64.0.1"))
        assertTrue(Pairing.isTailnet("100.127.255.254")) // private-scan: allow range edge in a test, no real host
        assertTrue(Pairing.isTailnet("box.tailXXXX.ts.net"))
        assertFalse(Pairing.isTailnet("100.63.0.1")) // private-scan: allow just below the tailnet range, test only
        assertFalse(Pairing.isTailnet("100.128.0.1")) // private-scan: allow just above the tailnet range, test only
        assertFalse(Pairing.isTailnet("192.0.2.1"))
        assertFalse(Pairing.isTailnet("example.com"))
        assertFalse(Pairing.isTailnet("ts.net"))
        assertFalse(Pairing.isTailnet("100.64.0.256"))
    }

    @Test
    fun parsesTheLink() {
        assertEquals(Pairing("100.64.0.7", 5272, token), Pairing.parse("taskdesk://pair?host=100.64.0.7&port=5272&token=$token"))
        assertEquals(Pairing("100.64.0.7", Pairing.DEFAULT_PORT, token), Pairing.parse("  taskdesk://pair?host=100.64.0.7&token=$token\n"))
        assertNull(Pairing.parse("taskdesk://pair?host=192.0.2.1&token=$token"))
        assertNull(Pairing.parse("taskdesk://pair?host=100.64.0.7&token=short"))
        assertNull(Pairing.parse("https://example.com/pair?host=100.64.0.7&token=$token"))
        assertNull(Pairing.parse("not a link"))
    }
}
