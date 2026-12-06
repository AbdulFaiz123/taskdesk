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

    suspend fun folders(): List<Folder> = json.decodeFromString(ListSerializer(Folder.serializer()), send("/api/folders"))
    suspend fun places(): List<Place> = json.decodeFromString(ListSerializer(Place.serializer()), send("/api/places"))

    /** A reply: `continue` lets the agent go on (the task goes back to Working). `askId`: the card it answers. */
    suspend fun reply(id: String, text: String, mode: String = "continue", askId: String? = null) {
        send("/api/tasks/$id/reply", "POST", buildMap { put("text", text); put("mode", mode); if (askId != null) put("askId", askId) })
    }

    /** A task action of the phone listener's allowlist (server/mobile.ts TASK_ACTIONS): next, todo, explain, archive,
     *  unarchive, remind, unremind, stop, resume, rename, card-command. */
    suspend fun action(id: String, name: String, body: Map<String, Any?> = emptyMap()) {
        send("/api/tasks/$id/$name", "POST", body)
    }

    suspend fun newTask(prompt: String, cwd: String, place: String?): TaskItem =
        json.decodeFromString(TaskItem.serializer(), send("/api/tasks", "POST", buildMap { put("prompt", prompt); put("cwd", cwd); if (place != null) put("place", place) }))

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
