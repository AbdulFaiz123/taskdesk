package dev.taskdesk.mobile

import dev.taskdesk.mobile.Previews.Kind
import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.api.json
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PreviewsTest {
    @Test
    fun kindsAndAddresses() {
        assertEquals(Kind.TASK_FILE, Previews.kindOf("/preview/abc123/report/index.html"))
        // Tailscale and the Taskdesk network alike: a task's files load on the preview's own origin, answered through the app's connection.
        assertEquals("${Previews.ORIGIN}/preview/abc123/report/index.html", Previews.resolve("/preview/abc123/report/index.html"))
        assertEquals(Kind.WEB, Previews.kindOf("https://box.tailXXXX.ts.net:8443/versions.html"))
        assertEquals(Kind.WEB, Previews.kindOf("https://claude.ai/public/artifacts/1234"))
        assertEquals(Kind.WEB, Previews.kindOf("https://abc.claude.site/artifacts/x"))
        assertEquals("https://claude.ai/public/artifacts/1234", Previews.resolve("https://claude.ai/public/artifacts/1234"))
        for (u in listOf("http://localhost:5173/", "http://127.0.0.1:8080/x", "https://localhost", "http://LOCALHOST:3000?x=1", "http://[::1]:4000/")) {
            assertEquals(u, Kind.ON_COMPUTER, Previews.kindOf(u))
            assertNull(Previews.resolve(u))
        }
        // A host that only starts with "localhost" is a web page.
        assertEquals(Kind.WEB, Previews.kindOf("https://localhost.example.com/"))
        assertEquals(Kind.NONE, Previews.kindOf("file:///tmp/a.html"))
        assertNull(Previews.resolve("file:///tmp/a.html"))
    }

    @Test
    fun theOriginMapsBackToTheServerPath() {
        val o = Previews.ORIGIN
        assertEquals("/preview/abcdefghijklmnopqrstuv/docs/My%20Plan.md?raw=1", Previews.serverPath("$o/preview/abcdefghijklmnopqrstuv/docs/My%20Plan.md?raw=1"))
        assertEquals("/preview/abcdefghijklmnopqrstuv/docs/img/a.png", Previews.serverPath("$o/preview/abcdefghijklmnopqrstuv/docs/img/a.png"))
        // Nothing but the task's files, nothing of another host or scheme, no way up.
        assertNull(Previews.serverPath("$o/api/tasks"))
        assertNull(Previews.serverPath("https://other.example/preview/x/a.html"))
        assertNull(Previews.serverPath("http://preview.taskdesk.invalid/preview/x/a.html"))
        assertNull(Previews.serverPath("$o:8443/preview/x/a.html"))
        assertNull(Previews.serverPath("$o/preview/x/../../api/tasks"))
    }

    @Test
    fun aFoldersRedirectBecomesAPageThatGoesOn() {
        val from = "${Previews.ORIGIN}/preview/abcdefghijklmnopqrstuv/site"
        val page = Previews.redirectPage("/preview/abcdefghijklmnopqrstuv/site/", from)!!
        assertTrue(page.contains("url=${Previews.ORIGIN}/preview/abcdefghijklmnopqrstuv/site/\""))
        assertNull(Previews.redirectPage("https://evil.example/", from))
        assertNull(Previews.redirectPage("/api/tasks", from))
    }

    @Test
    fun onlyTheFilesHeadersGoToTheServer() {
        val h = Previews.forwarded(mapOf("range" to "bytes=0-9", "Accept" to "text/html", "Cookie" to "x", "User-Agent" to "y"), mainFrame = true)
        assertEquals(mapOf("Range" to "bytes=0-9", "Accept" to "text/html", "Sec-Fetch-Dest" to "document"), h)
        assertEquals("empty", Previews.forwarded(emptyMap(), mainFrame = false)["Sec-Fetch-Dest"])
    }

    @Test
    fun namesWhereAndAgo() {
        assertEquals("index.html", Previews.whereOf("/preview/abc123/report/index.html?x=1"))
        assertEquals("page.html", Previews.whereOf("${Previews.ORIGIN}/preview/abc123/sub/page.html"))
        assertEquals("box.tailXXXX.ts.net:8443", Previews.whereOf("https://box.tailXXXX.ts.net:8443/versions.html"))
        assertEquals("claude.ai", Previews.whereOf("https://claude.ai/public/artifacts/1"))
        assertEquals("Checkout", Previews.nameOf("https://x.example/a", "  Checkout "))
        assertEquals("box:8443/versions.html", Previews.nameOf("https://box.tailXXXX.ts.net:8443/versions.html", ""))
        assertEquals("report.pdf", Previews.nameOf("/preview/t/report.pdf", ""))
        val now = 1_800_000_000_000.0
        assertEquals("now", Previews.ago(now - 10_000, now))
        assertEquals("5 min", Previews.ago(now - 5 * 60_000, now))
        assertEquals("2 h", Previews.ago(now - 2 * 3_600_000, now))
        assertEquals("3 d", Previews.ago(now - 3 * 86_400_000.0, now))
        assertFalse(Previews.away(null, "http://h/a"))
        assertFalse(Previews.away("http://h/a/#top", "http://h/a"))
        assertTrue(Previews.away("http://h/b", "http://h/a"))
    }

    @Test
    fun taskReadsPreviews() {
        val t = json.decodeFromString(TaskItem.serializer(), """{"id":"t1","previews":[{"url":"/preview/a/x.html","label":"X","at":5}],"other":1}""")
        assertEquals(listOf(TaskItem.PreviewRef("/preview/a/x.html", "X", 5.0)), t.previews)
        assertNull(json.decodeFromString(TaskItem.serializer(), """{"id":"t2"}""").previews)
    }
}

/** Every case of web/picker.cases.json (made from web/picker.ts; web/picker.test.ts and the iPhone run them too). */
class PicksTest {
    @Test
    fun everyCase() {
        val text = javaClass.classLoader!!.getResource("picker.cases.json")!!.readText()
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 3)
        for (c in cases) {
            val o = c.jsonObject
            val (body, picks) = Picks.split(o["text"]!!.jsonPrimitive.content)
            assertEquals(o["body"]!!.jsonPrimitive.content, body)
            val want = o["picks"]!!.jsonArray.map { p ->
                val q = p.jsonObject
                fun s(k: String) = q[k]!!.jsonPrimitive.content
                Picks.Shown(q["n"]!!.jsonPrimitive.int, s("what"), s("source"), s("selector"), s("url"))
            }
            assertEquals(want, picks)
        }
    }

    @Test
    fun theBlockOnlyCountsOnItsOwnLine() {
        val t = "I mean ${Picks.HEAD} here"
        assertEquals(t to emptyList<Picks.Shown>(), Picks.split(t))
    }
}
