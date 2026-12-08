package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/**
 * The agent's step list (Claude Code's TaskCreate/TaskUpdate, TodoWrite in older CLIs), read from the chat's tool events:
 * the same rules as web/plan.ts and ios/Taskdesk/Plan.swift, checked by the same cases (web/plan.cases.json,
 * PlanRulesTest). The phone listener sends these tools' input as `args` and their result (server/mobile.ts slimEvents).
 * Pure.
 */
object PlanRules {
    enum class Status(val wire: String) { PENDING("pending"), IN_PROGRESS("in_progress"), COMPLETED("completed") }
    /** `at`: when the step last moved on (1, 2, 3, …): taken up, then again when done. Orders the shown list. */
    data class Item(val id: String, val content: String, val activeForm: String?, val status: Status, val at: Int? = null) {
        /** What the step does right now while in progress, else its name. */
        val text: String get() = if (status == Status.IN_PROGRESS && !activeForm.isNullOrEmpty()) activeForm else content
    }
    /** What the rules read of a chat event. */
    data class Ev(val kind: String, val name: String?, val args: String?, val result: String?, val hidden: Boolean = false, val by: String? = null)
    data class Head(val done: Int, val of: Int, val index: Int)

    val TOOLS = setOf("TodoWrite", "TaskCreate", "TaskUpdate")
    private val json = Json { ignoreUnknownKeys = true }

    private fun str(o: JsonObject, k: String): String? = (o[k] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
    /** Like JS String(v): a number or a string as text. */
    private fun text(o: JsonObject, k: String): String? = (o[k] as? JsonPrimitive)?.contentOrNull
    private fun status(v: String?): Status? = Status.entries.firstOrNull { it.wire == v }

    /** Applies one tool event to a plan (null: no plan yet). */
    fun apply(plan: List<Item>?, ev: Ev): List<Item>? {
        if (ev.kind != "tool" || ev.name !in TOOLS || ev.hidden) return plan
        val input = runCatching { json.parseToJsonElement(ev.args ?: "") as? JsonObject }.getOrNull() ?: return plan
        when (ev.name) {
            "TodoWrite" -> {
                val todos = input["todos"] as? JsonArray ?: return plan
                return todos.mapIndexed { i, t ->
                    val o = t as? JsonObject ?: JsonObject(emptyMap())
                    Item((i + 1).toString(), text(o, "content") ?: "", str(o, "activeForm"), status(str(o, "status")) ?: Status.PENDING)
                }
            }
            "TaskCreate" -> {
                // Claude Code numbers a session's steps 1, 2, 3, … ("Task #3 created"); without the result yet, the next one.
                val last = maxOf(0, (plan ?: emptyList()).maxOfOrNull { it.id.toIntOrNull() ?: 0 } ?: 0)
                val id = ev.result?.let { Regex("#(\\d+)").find(it)?.groupValues?.get(1) } ?: (last + 1).toString()
                // A new list: a new session starts again at #1, and a list that is all done makes room for the next one.
                val fresh = plan.isNullOrEmpty() || id == "1" || plan.all { it.status == Status.COMPLETED }
                val item = Item(id, (str(input, "subject") ?: str(input, "description") ?: "").trim(), str(input, "activeForm"), Status.PENDING)
                return (if (fresh) emptyList() else plan!!.filter { it.id != id }) + item
            }
            else -> {
                plan ?: return null
                val id = text(input, "taskId") ?: ""
                if (str(input, "status") == "deleted") return plan.filter { it.id != id }
                val st = status(str(input, "status"))
                val subject = str(input, "subject")?.trim()?.takeIf { it.isNotEmpty() }
                val form = str(input, "activeForm")
                // A step that moves on (taken up, or done) gets the next number: done steps then line up in the order they
                // were finished, steps in progress in the order they were taken up.
                val next = (plan.mapNotNull { it.at }.maxOrNull() ?: 0) + 1
                return plan.map { p ->
                    if (p.id != id) p
                    else p.copy(status = st ?: p.status, content = subject ?: p.content, activeForm = form ?: p.activeForm,
                        at = if (st != null && st != Status.PENDING && st != p.status) next else p.at)
                }
            }
        }
    }

    /** The steps as progress reads: the done ones in the order they were finished, then the ones in progress, then the
     *  open ones in the order the agent made them (web/plan.ts workOrder). */
    fun workOrder(plan: List<Item>): List<Item> {
        fun by(st: Status) = plan.filter { it.status == st }.sortedBy { it.at ?: Int.MAX_VALUE }
        return by(Status.COMPLETED) + by(Status.IN_PROGRESS) + plan.filter { it.status == Status.PENDING }
    }

    /** Tool calls after a message of the person without any change to the list: the agent went on to other work. */
    const val STALE_AFTER_MESSAGE = 5
    /** Tool calls without any change to a list that still has open steps: the agent no longer follows it. */
    const val STALE_AFTER = 50

    /** The current step list of a chat in work order (null: none, or none the agent still follows). A done card closes the
     *  list (its open steps count as done); a list with open steps the agent stopped updating is not shown. */
    fun of(events: List<Ev>): List<Item>? {
        var plan: List<Item>? = null
        var message = false // the person wrote after the last change of the list
        var work = 0 // tool calls since the last change of the list (since that message, when there is one)
        for (e in events) {
            if (e.hidden) continue
            if (e.kind == "tool" && e.name in TOOLS) {
                plan = apply(plan, e); message = false; work = 0
            } else if (e.kind == "done") {
                if (plan?.any { it.status != Status.COMPLETED } == true) plan = plan.map { it.copy(status = Status.COMPLETED) }
            } else if (e.kind == "user" && e.by == "person") {
                if (!message) work = 0
                message = true
            } else if (e.kind == "tool") work++
        }
        if (plan.isNullOrEmpty()) return null
        val open = plan.any { it.status != Status.COMPLETED }
        if (open && work >= (if (message) STALE_AFTER_MESSAGE else STALE_AFTER)) return null
        return workOrder(plan)
    }

    fun ofChat(events: List<ChatEvent>): List<Item>? =
        of(events.map { Ev(it.kind, it.name, it.args, it.result, it.hidden != null, it.by) })

    /** Steps show only when they help: two or more. */
    fun shows(plan: List<Item>?): Boolean = (plan?.size ?: 0) >= 2

    /** The step in progress (the newest one started, else the first open one) and the counts, for one line. */
    fun head(plan: List<Item>): Head {
        val done = plan.count { it.status == Status.COMPLETED }
        var index = plan.indexOfLast { it.status == Status.IN_PROGRESS }
        if (index < 0) index = plan.indexOfFirst { it.status != Status.COMPLETED }
        return Head(done, plan.size, index)
    }
}
