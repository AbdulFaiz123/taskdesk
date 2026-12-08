package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.api.TodosPage
import dev.taskdesk.mobile.api.json
import kotlinx.serialization.builtins.ListSerializer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class DemoTest {
    private fun tasks() = json.decodeFromString(ListSerializer(TaskItem.serializer()), Demo.handle("/api/tasks", "GET", null))
    private fun events(id: String) = json.decodeFromString(ListSerializer(ChatEvent.serializer()), Demo.handle("/api/tasks/$id/events", "GET", null))

    @Before fun reset() = Demo.reset()

    @Test fun samplesDecodeLikeTheServersJson() {
        val list = tasks()
        assertEquals(10, list.size)
        // A task that waits for room (Start now) and a reply with a quote (web/quote.ts).
        assertEquals("the server is busy and your computer is offline", list.first { it.id == "t10" }.placeWait?.reason)
        assertEquals("No, admin keys stay unlimited.", Quotes.split(events("t5").last().text.orEmpty()).second)
        // The sign-in card opens the demo's server browser on its page.
        assertEquals(DemoLive.SIGN_IN, events("t9").first { it.kind == "ask" }.browser)
        assertTrue(Demo.handle("/api/browser", "GET", null).contains("\"enabled\":true"))
        assertEquals("ask", list.first { it.id == "t1" }.pending)
        assertTrue(events("t1").any { it.kind == "ask" })
        assertEquals(3, json.decodeFromString(TodosPage.serializer(), Demo.handle("/api/todos", "GET", null)).todos.size)
    }

    @Test fun startNowStartsAWaitingTask() {
        Demo.handle("/api/tasks/t10/start-now", "POST", "{}")
        val t = tasks().first { it.id == "t10" }
        assertEquals(null, t.placeWait)
        assertTrue(t.busy)
    }

    @Test fun aReplySetsTheTaskToWork() {
        Demo.handle("/api/tasks/t1/reply", "POST", """{"text":"EU","mode":"continue","askId":"a3"}""")
        val t = tasks().first { it.id == "t1" }
        assertTrue(t.busy)
        assertEquals("EU", events("t1").last().text)
    }

    @Test fun archiveAndNewTask() {
        Demo.handle("/api/tasks/t2/archive", "POST", "{}")
        assertEquals("archived", tasks().first { it.id == "t2" }.status)
        Demo.handle("/api/tasks", "POST", """{"prompt":"Write the release notes","cwd":"/home/alice/Source/docs"}""")
        assertEquals("Write the release notes", tasks().first().title)
        assertFalse(Pairing.demo.baseUrl.isEmpty())
        assertTrue(Pairing.demo.isDemo)
    }
}
