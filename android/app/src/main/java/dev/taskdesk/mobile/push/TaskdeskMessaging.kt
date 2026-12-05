package dev.taskdesk.mobile.push

import android.app.PendingIntent
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import dev.taskdesk.mobile.MainActivity
import dev.taskdesk.mobile.R
import dev.taskdesk.mobile.TaskdeskApp

/**
 * FCM data messages from server/fcm.ts (the same fields as the iPhone's APNs payload): the app builds the
 * notification itself; a tap opens the task. `clear` (a retraction: the task no longer needs you) removes them.
 */
class TaskdeskMessaging : FirebaseMessagingService() {
    override fun onNewToken(token: String) = Push.register(this, token)

    override fun onMessageReceived(message: RemoteMessage) {
        val d = message.data
        val nm = NotificationManagerCompat.from(this)
        d["clear"]?.split(',')?.filter { it.isNotBlank() }?.forEach { nm.cancel(it, 1) }
        val title = d["title"] ?: return
        val taskId = d["taskId"]
        val open = Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(MainActivity.EXTRA_TASK, taskId)
            .putExtra(MainActivity.EXTRA_OPEN, d["open"])
        val tag = taskId ?: d["open"] ?: "taskdesk"
        val pi = PendingIntent.getActivity(this, tag.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(this, if (taskId != null) TaskdeskApp.CHANNEL_TASKS else TaskdeskApp.CHANNEL_OTHER)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(title)
            .setContentText(d["body"])
            .setStyle(NotificationCompat.BigTextStyle().bigText(d["body"]))
            .setSubText(d["subtitle"])
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setPriority(if (d["urgent"] == "1" || taskId != null) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .build()
        runCatching { nm.notify(tag, 1, n) } // SecurityException when notifications are not allowed: nothing to show
    }
}
