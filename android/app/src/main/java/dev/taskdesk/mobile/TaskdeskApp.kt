package dev.taskdesk.mobile

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions

class TaskdeskApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Push only in a build with the Firebase values of a project (gradle.properties, taskdesk.fcm.*); without them
        // the app runs without push, like an iPhone build without the push entitlement.
        if (BuildConfig.FCM_APP_ID.isNotEmpty() && FirebaseApp.getApps(this).isEmpty()) {
            FirebaseApp.initializeApp(
                this,
                FirebaseOptions.Builder()
                    .setApplicationId(BuildConfig.FCM_APP_ID)
                    .setApiKey(BuildConfig.FCM_API_KEY)
                    .setProjectId(BuildConfig.FCM_PROJECT_ID)
                    .setGcmSenderId(BuildConfig.FCM_SENDER_ID)
                    .build(),
            )
        }
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL_TASKS, "Tasks that need you", NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(CHANNEL_OTHER, "Reminders and sign-ins", NotificationManager.IMPORTANCE_DEFAULT))
    }

    companion object {
        const val CHANNEL_TASKS = "tasks"
        const val CHANNEL_OTHER = "other"
        val pushBuilt: Boolean get() = BuildConfig.FCM_APP_ID.isNotEmpty()
    }
}
