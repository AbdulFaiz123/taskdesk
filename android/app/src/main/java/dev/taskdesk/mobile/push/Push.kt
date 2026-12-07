package dev.taskdesk.mobile.push

import android.content.Context
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessaging
import dev.taskdesk.mobile.BuildConfig
import dev.taskdesk.mobile.Pairing
import dev.taskdesk.mobile.TaskdeskApp
import dev.taskdesk.mobile.api.Api
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/** The phone's FCM token on the server (POST /api/push, platform "fcm"), like ios/Taskdesk/Push.swift. */
object Push {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Sends the current token, on every start and after pairing (tokens can change). */
    fun register(ctx: Context, token: String? = null) {
        if (!TaskdeskApp.pushBuilt) return
        val pairing = Pairing.load(ctx)?.takeUnless { it.isDemo } ?: return
        scope.launch {
            runCatching {
                val t = token ?: fcmToken() ?: return@launch
                Api(pairing).registerPush(
                    t, Build.MODEL ?: "Android", muted = !NotificationManagerCompat.from(ctx).areNotificationsEnabled(),
                    key = PushSeal.keyBase64(ctx), bundle = BuildConfig.APPLICATION_ID, project = BuildConfig.FCM_PROJECT_ID,
                )
            }
        }
    }

    /** The FCM token, or null when Firebase cannot give one now. */
    private suspend fun fcmToken(): String? = suspendCancellableCoroutine { c ->
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { c.resume(it) }
            .addOnFailureListener { c.resume(null) }
    }

    suspend fun unregister(ctx: Context, pairing: Pairing) {
        if (!TaskdeskApp.pushBuilt) return
        fcmToken()?.let { t -> runCatching { Api(pairing).removePush(t) } }
        PushSeal.forget(ctx) // a new pairing gets a new key
    }
}
