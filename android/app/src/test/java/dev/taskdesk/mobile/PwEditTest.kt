package dev.taskdesk.mobile

import dev.taskdesk.mobile.vault.PwEdit
import dev.taskdesk.mobile.vault.PwItem
import dev.taskdesk.mobile.vault.PwSecrets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** New login and Edit on the phone: only changed fields go, sealed; null deletes; urls only when changed. */
class PwEditTest {
    private val seal: (String, String) -> Map<String, Any?> = { f, v -> mapOf("sealed" to "$f=$v") }

    @Test fun newLogin() {
        val b = PwEdit.body("v1", "id1", null, " GitHub ", "https://github.com", emptyMap(),
            mapOf("username" to "alice", "password" to "pw", "otp" to "", "notes" to ""), seal)
        assertEquals("v1", b["vault"])
        assertEquals("id1", b["id"])
        assertEquals("GitHub", b["title"])
        assertEquals("login", b["kind"])
        assertEquals(listOf("https://github.com"), b["urls"])
        assertEquals(mapOf("username" to mapOf("sealed" to "username=alice"), "password" to mapOf("sealed" to "password=pw")), b["fields"])
    }

    @Test fun editSendsOnlyChanges() {
        val item = PwItem(id = "id1", title = "GitHub", urls = listOf("https://github.com"))
        val was = PwEdit.values(PwSecrets(username = "alice", password = "old", notes = "n"))
        val b = PwEdit.body("v1", "id1", item, "GitHub", "https://github.com", was,
            mapOf("username" to "alice", "password" to "new", "otp" to "", "notes" to ""), seal)
        assertEquals(mapOf("password" to mapOf("sealed" to "password=new"), "notes" to null), b["fields"])
        assertFalse("no kind on a change", b.containsKey("kind"))
        assertFalse("urls only when the website changed", b.containsKey("urls"))
        val moved = PwEdit.body("v1", "id1", item, "GitHub", "", was, was, seal)
        assertEquals(emptyList<String>(), moved["urls"])
        assertEquals(emptyMap<String, Any?>(), moved["fields"])
    }

    @Test fun generate() {
        repeat(200) {
            val s = PwEdit.generate()
            assertEquals(24, s.length)
            assertTrue(s.any { it in "abcdefghijkmnopqrstuvwxyz" } && s.any { it in "ABCDEFGHJKLMNPQRSTUVWXYZ" } && s.any { it in "23456789" } && s.any { it in "-_.!@#%+=" })
            assertFalse("no look-alikes", s.any { it in "lIO01" })
        }
    }

    @Test fun title() {
        assertEquals("Mine", PwEdit.title(" Mine ", "https://x.com", "a"))
        assertEquals("github.com", PwEdit.title("", "https://www.github.com/login", "a"))
        assertEquals("alice", PwEdit.title("", "", "alice"))
    }
}
