package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.CareFailure
import dev.taskdesk.mobile.api.CareStatus
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every case of web/care.cases.json (the test resources include web/), the cases web/care.test.ts and
 *  ios/TaskdeskTests/CareTests.swift run too. */
class CareTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val cases = Json.parseToJsonElement(javaClass.classLoader!!.getResource("care.cases.json")!!.readText()).jsonObject
    private fun s(o: JsonObject, k: String) = o[k]!!.jsonPrimitive.content

    @Test
    fun stateCases() {
        val list = cases["state"]!!.jsonArray
        assertTrue(list.size >= 6)
        for (c in list) {
            val o = c.jsonObject
            val i = o["in"]!!.jsonObject
            val f = CareFailure(
                id = "f_1", kind = "run-failed", task = "t", title = "Mail", text = "Failed: x",
                fixedAt = i["fixedAt"]?.jsonPrimitive?.doubleOrNull,
                repair = i["repair"]?.let { json.decodeFromJsonElement(CareFailure.Repair.serializer(), it) },
                report = i["report"]?.let { json.decodeFromJsonElement(CareFailure.Report.serializer(), it) },
            )
            val out = o["out"]!!.jsonObject
            assertEquals(s(o, "name"), CareRules.Label(s(out, "text"), s(out, "tone")), CareRules.failureState(f))
        }
    }

    @Test
    fun kindCases() {
        for (c in cases["kind"]!!.jsonArray) { val o = c.jsonObject; assertEquals(s(o, "out"), CareRules.kindLabel(s(o, "in"))) }
    }

    @Test
    fun updateCases() {
        for (c in cases["update"]!!.jsonArray) {
            val o = c.jsonObject
            val u = json.decodeFromJsonElement(CareStatus.Update.serializer(), o["in"]!!)
            val out = o["out"]!!.jsonObject
            assertEquals(s(o, "name"), CareRules.Line(s(out, "text"), out["warn"]!!.jsonPrimitive.booleanOrNull!!), CareRules.updateLine(u))
        }
    }

    @Test
    fun nightlyCases() {
        for (c in cases["nightly"]!!.jsonArray) {
            val o = c.jsonObject
            val n = json.decodeFromJsonElement(CareStatus.Nightly.serializer(), o["in"]!!)
            assertEquals(s(o, "name"), s(o, "out"), CareRules.nightlyLine(n, o["now"]!!.jsonPrimitive.doubleOrNull!!))
        }
    }

    @Test
    fun reportChoices() {
        val want = cases["reports"]!!.jsonArray.map { val o = it.jsonObject; s(o, "id") + "=" + s(o, "label") }
        assertEquals(want, CareRules.reports.map { it.first + "=" + it.second })
    }
}
