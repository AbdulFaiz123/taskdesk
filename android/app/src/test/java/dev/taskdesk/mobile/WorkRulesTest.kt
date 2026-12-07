package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.TaskItem
import org.junit.Assert.assertEquals
import org.junit.Test

/** The work list's order, the same cases as server/worklist.test.ts. */
class WorkRulesTest {
    private fun w(id: String, status: String, created: Double, done: Double? = null) = TaskItem.WorkItem(id = id, title = id, status = status, createdAt = created, updatedAt = done ?: created, doneAt = done)

    @Test fun order() {
        val list = listOf(w("d1", "done", 1.0, 1.0), w("b2", "backlog", 5.0), w("d2", "done", 2.0, 9.0), w("b1", "backlog", 2.0), w("n1", "doing", 7.0))
        assertEquals(listOf("n1", "b1", "b2", "d2", "d1"), WorkRules.sorted(list).map { it.id })
        assertEquals(emptyList<TaskItem.WorkItem>(), WorkRules.sorted(null))
    }

    @Test fun lastText() {
        assertEquals("Nothing new", WorkRules.lastText(TaskItem.Workflow.Last(end = "quiet")))
        assertEquals("3 new issues", WorkRules.lastText(TaskItem.Workflow.Last(end = "report", text = "3 new issues")))
    }
}
