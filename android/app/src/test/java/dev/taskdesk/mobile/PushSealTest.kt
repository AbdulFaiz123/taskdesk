package dev.taskdesk.mobile

import dev.taskdesk.mobile.push.PushSeal
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File
import java.util.Base64

/** The phone's half of server/pushrelay.ts: a notification the server sealed for an Android phone
 *  (server/pushseal.fcm.cases.json, made by server/pushrelay.test.ts) opens with the phone's key into the FCM data map. */
class PushSealTest {
    private val case by lazy { Json.parseToJsonElement(File("../../server/pushseal.fcm.cases.json").readText()).jsonObject }
    private fun str(k: String) = case[k]!!.jsonPrimitive.content

    @Test fun serverSealOpens() {
        assertEquals(PushSeal.AAD, str("aad"))
        val opened = PushSeal.open(str("sealed"), Base64.getDecoder().decode(str("key")))!!
        val want = case["data"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content }
        assertEquals(want, opened)
        assertEquals("Fix the login", opened["title"])
        assertEquals("td-ask-option", opened["category"])
        assertEquals("Yes", opened["answer"])
    }

    @Test fun wrongKeyOrDamagedBlobDoesNotOpen() {
        assertNull(PushSeal.open(str("sealed"), ByteArray(32) { 1 }))
        val raw = Base64.getDecoder().decode(str("sealed")).also { it[20] = (it[20].toInt() xor 1).toByte() }
        assertNull(PushSeal.open(Base64.getEncoder().encodeToString(raw), Base64.getDecoder().decode(str("key"))))
        assertNull(PushSeal.open("not base64!", Base64.getDecoder().decode(str("key"))))
    }
}
