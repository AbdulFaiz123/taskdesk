package dev.taskdesk.mobile.push

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat
import dev.taskdesk.mobile.Pairing
import dev.taskdesk.mobile.api.Api
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The buttons of a notification (the iPhone's categories, server push.ts categoryOf): `td-ask-option` answers the open
 * card with its first option (the agent's recommendation), `td-done` archives the task. Runs without opening the app.
 */
class NotificationActions : BroadcastReceiver() {
    companion object {
        const val ANSWER = "dev.taskdesk.mobile.ANSWER"
        const val ARCHIVE = "dev.taskdesk.mobile.ARCHIVE"
        const val TASK = "taskId"
        const val ASK = "askId"
        const val TEXT = "answer"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val taskId = intent.getStringExtra(TASK) ?: return
        val pairing = Pairing.load(context) ?: return
        val done = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            val result = runCatching {
                val api = Api(pairing)
                when (intent.action) {
                    ANSWER -> api.reply(taskId, intent.getStringExtra(TEXT) ?: return@runCatching, askId = intent.getStringExtra(ASK))
                    ARCHIVE -> api.action(taskId, "archive")
                }
            }
            withContext(Dispatchers.Main) {
                if (result.isSuccess) NotificationManagerCompat.from(context).cancel(taskId, 1)
                else Toast.makeText(context, result.exceptionOrNull()?.message ?: "Did not go through.", Toast.LENGTH_LONG).show()
            }
            done.finish()
        }
    }
}
