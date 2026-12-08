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
        // The Taskdesk network's node (MeshNode) runs while the app is in front: it starts when the app comes to the
        // front and stops when it goes to the background.
        MeshNode.init(this)
        // This phone's own settings: notifications, links and the Quick link, Live text.
        dev.taskdesk.mobile.push.Push.load(this)
        LinkOpening.load(this)
        LiveText.load(this)
        androidx.lifecycle.ProcessLifecycleOwner.get().lifecycle.addObserver(object : androidx.lifecycle.DefaultLifecycleObserver {
            override fun onStart(owner: androidx.lifecycle.LifecycleOwner) {
                MeshNode.setForeground(true, Pairing.load(this@TaskdeskApp)?.mesh)
            }
            override fun onStop(owner: androidx.lifecycle.LifecycleOwner) = MeshNode.setForeground(false, null)
        })
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL_TASKS, "Tasks that need you", NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(CHANNEL_OTHER, "Reminders and sign-ins", NotificationManager.IMPORTANCE_DEFAULT))
        // Priority tasks (Priority.kt): their cards show as heads-up, so they get through while the phone is in use.
        nm.createNotificationChannel(NotificationChannel(CHANNEL_PRIORITY, "Priority tasks", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Cards of the tasks you marked as priority"
            enableVibration(true)
        })
    }

    companion object {
        const val CHANNEL_TASKS = "tasks"
        const val CHANNEL_OTHER = "other"
        const val CHANNEL_PRIORITY = "priority"
        val pushBuilt: Boolean get() = BuildConfig.FCM_APP_ID.isNotEmpty()
    }
}
