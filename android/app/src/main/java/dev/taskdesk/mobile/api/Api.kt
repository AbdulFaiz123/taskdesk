package dev.taskdesk.mobile.api

import dev.taskdesk.mobile.Pairing
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class ApiException(val code: Int, message: String) : Exception(message)

/**
 * The phone listener's calls (server/mobile.ts; the same allowlist as the iPhone app, ios/Taskdesk/API.swift):
 * plain HTTP on the tailnet, the pairing token as a bearer token.
 */
class Api(private val pairing: Pairing) {
    companion object {
        private val client = OkHttpClient.Builder()
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .build()
        private val JSON_TYPE = "application/json".toMediaType()
    }

    private suspend fun send(path: String, method: String = "GET", body: Map<String, Any?>? = null): String = withContext(Dispatchers.IO) {
        val b = Request.Builder().url(pairing.baseUrl + path).header("Authorization", "Bearer ${pairing.token}")
        if (body != null) b.method(method, encode(body).toString().toRequestBody(JSON_TYPE)) else b.method(method, null)
        try {
            client.newCall(b.build()).execute().use { r ->
                val text = r.body?.string().orEmpty()
                if (!r.isSuccessful) {
                    val msg = runCatching { json.parseToJsonElement(text).jsonObject["error"]?.jsonPrimitive?.content }.getOrNull()
                    throw ApiException(r.code, if (r.code == 401) "The pairing token is wrong. Pair again." else msg ?: "Error ${r.code}")
                }
                text
            }
        } catch (e: IOException) {
            throw ApiException(0, "Cannot reach your Taskdesk. Is Tailscale on? (${e.message})")
        }
    }

    suspend fun tasks(): List<TaskItem> = json.decodeFromString(ListSerializer(TaskItem.serializer()), send("/api/tasks"))
    suspend fun events(id: String): List<ChatEvent> = json.decodeFromString(ListSerializer(ChatEvent.serializer()), send("/api/tasks/$id/events"))
    suspend fun me(): Me = json.decodeFromString(Me.serializer(), send("/api/me"))

    /** A plain reply: `continue` lets the agent go on (the task goes back to Working). */
    suspend fun reply(id: String, text: String, mode: String = "continue") {
        send("/api/tasks/$id/reply", "POST", mapOf("text" to text, "mode" to mode))
    }

    /** The phone's FCM token (server push.ts registerDevice, platform "fcm"). */
    suspend fun registerPush(token: String, name: String, muted: Boolean) {
        send("/api/push", "POST", mapOf("token" to token, "platform" to "fcm", "env" to "production", "name" to name, "muted" to muted))
    }

    suspend fun removePush(token: String) {
        send("/api/push/remove", "POST", mapOf("token" to token))
    }
}

private fun encode(v: Any?): JsonElement = when (v) {
    null -> kotlinx.serialization.json.JsonNull
    is String -> JsonPrimitive(v)
    is Number -> JsonPrimitive(v)
    is Boolean -> JsonPrimitive(v)
    is Map<*, *> -> JsonObject(v.entries.associate { (k, x) -> k.toString() to encode(x) })
    is List<*> -> kotlinx.serialization.json.JsonArray(v.map { encode(it) })
    else -> JsonPrimitive(v.toString())
}
