package dev.taskdesk.mobile

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Every case of web/quote.cases.json (the test resources include web/: app/build.gradle.kts), the cases web/quote.test.ts
 * and ios/TaskdeskTests/QuoteTests.swift run too.
 */
class QuoteTest {
    private val cases = Json.parseToJsonElement(javaClass.classLoader!!.getResource("quote.cases.json")!!.readText()).jsonObject

    @Test
    fun everySplitCase() {
        val list = cases["split"]!!.jsonArray
        assertTrue(list.size >= 5)
        for (c in list) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val r = Quote.split(o["text"]!!.jsonPrimitive.content)
            val q = o["quote"]
            if (q == null || q is JsonNull) assertNull(name, r.quote)
            else {
                assertEquals(name, q.jsonObject["who"]!!.jsonPrimitive.content, r.quote?.who)
                assertEquals(name, q.jsonObject["excerpt"]!!.jsonPrimitive.content, r.quote?.excerpt)
            }
            assertEquals(name, o["body"]!!.jsonPrimitive.content, r.body)
        }
    }

    @Test
    fun whoTheBlockNames() {
        assertEquals("Agent", Quote.whoLabel("the agent's message"))
        assertEquals("You", Quote.whoLabel("my message"))
        assertEquals("Alice", Quote.whoLabel("Alice's message"))
    }

    @Test
    fun everyExcerptCase() {
        val list = cases["excerpt"]!!.jsonArray
        assertTrue(list.size >= 5)
        for (c in list) {
            val o = c.jsonObject
            assertEquals(o["name"]!!.jsonPrimitive.content, o["excerpt"]!!.jsonPrimitive.content, Quote.excerptOf(o["text"]!!.jsonPrimitive.content))
        }
    }
}
