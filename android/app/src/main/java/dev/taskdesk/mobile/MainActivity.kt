package dev.taskdesk.mobile

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import dev.taskdesk.mobile.push.Push
import dev.taskdesk.mobile.ui.ChatScreen
import dev.taskdesk.mobile.ui.PairScreen
import dev.taskdesk.mobile.ui.TaskListScreen
import dev.taskdesk.mobile.ui.TaskdeskTheme

class MainActivity : ComponentActivity() {
    companion object {
        const val EXTRA_TASK = "taskId"
        const val EXTRA_OPEN = "open"
    }

    private val store: Store by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handle(intent)
        Push.register(this)
        askForNotifications()
        setContent {
            TaskdeskTheme {
                val pairing by store.pairing.collectAsState()
                val tasks by store.tasks.collectAsState()
                val loaded by store.loaded.collectAsState()
                val error by store.error.collectAsState()
                val segment by store.segment.collectAsState()
                val open by store.openTask.collectAsState()
                val events by store.events.collectAsState()
                val sending by store.sending.collectAsState()
                when {
                    pairing == null -> PairScreen(onPair = store::pair)
                    open != null -> {
                        BackHandler { store.open(null) }
                        ChatScreen(tasks.firstOrNull { it.id == open }, events, sending, error, onBack = { store.open(null) }, onSend = store::reply)
                    }
                    else -> TaskListScreen(tasks, loaded, error, segment, store::setSegment, onOpen = store::open, onUnpair = store::unpair)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    override fun onStart() {
        super.onStart()
        store.start()
    }

    override fun onStop() {
        super.onStop()
        store.stop()
    }

    /** A pairing link from the camera, or a tap on a notification (its task). */
    private fun handle(intent: Intent?) {
        val data = intent?.dataString
        if (data != null && data.startsWith("taskdesk://pair")) {
            val ok = store.pair(data)
            Toast.makeText(this, if (ok) "Paired." else "Not a pairing link of a Taskdesk on your tailnet.", Toast.LENGTH_LONG).show()
        }
        intent?.getStringExtra(EXTRA_TASK)?.let { store.open(it) }
    }

    private fun askForNotifications() {
        if (!TaskdeskApp.pushBuilt || Build.VERSION.SDK_INT < 33) return
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }
}
