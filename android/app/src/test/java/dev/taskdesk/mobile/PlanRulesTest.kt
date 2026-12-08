package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ChatEvent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.int
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every case of web/plan.cases.json, the cases web/plan.test.ts and ios/TaskdeskTests/PlanTests.swift run too. */
class PlanRulesTest {
    @Test
    fun everyCase() {
        val text = javaClass.classLoader!!.getResource("plan.cases.json")!!.readText()
        val cases = Json.parseToJsonElement(text).jsonObject["cases"]!!.jsonArray
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val events = o["events"]!!.jsonArray.map { e ->
                val x = e.jsonObject
                fun s(k: String) = x[k]?.jsonPrimitive?.contentOrNull
                PlanRules.Ev(s("kind")!!, s("name"), s("args"), s("result"), x.containsKey("hidden"), s("by"))
            }
            val plan = PlanRules.of(events)
            val want = (o["plan"] as? JsonArray)?.map { i ->
                val y = i.jsonObject
                listOf("id", "content", "status", "text").joinToString("|") { y[it]!!.jsonPrimitive.content }
            }
            assertEquals(name, want, plan?.map { "${it.id}|${it.content}|${it.status.wire}|${it.text}" })
            assertEquals(name, o["show"]!!.jsonPrimitive.booleanOrNull, PlanRules.shows(plan))
            val head = o["head"]?.takeIf { it !is JsonNull }?.jsonObject
            assertEquals(name, head?.let { "${it["done"]!!.jsonPrimitive.int}/${it["of"]!!.jsonPrimitive.int}/${it["index"]!!.jsonPrimitive.int}" },
                plan?.let { PlanRules.head(it) }?.let { "${it.done}/${it.of}/${it.index}" })
        }
    }

    /** Chat events as the app decodes them: a step-list tool's `args` and `result` come through. */
    @Test
    fun chatEventsDecode() {
        val json = Json { ignoreUnknownKeys = true }
        val text = """[{"id":"a","kind":"tool","name":"TaskCreate","args":"{\"subject\":\"A\"}","result":"Task #1 created"},
            {"id":"b","kind":"tool","name":"TaskCreate","args":"{\"subject\":\"B\",\"activeForm\":\"Doing B\"}","result":"Task #2 created"},
            {"id":"c","kind":"tool","name":"TaskUpdate","args":"{\"taskId\":\"2\",\"status\":\"in_progress\"}"}]"""
        val plan = PlanRules.ofChat(json.decodeFromString<List<ChatEvent>>(text))!!
        assertEquals(listOf("Doing B", "A"), plan.map { it.text }) // work order: the step taken up first
        assertEquals(0, PlanRules.head(plan).index)
    }
}
