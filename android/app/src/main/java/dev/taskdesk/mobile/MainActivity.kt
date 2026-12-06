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
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import dev.taskdesk.mobile.push.Push
import dev.taskdesk.mobile.ui.CardActions
import dev.taskdesk.mobile.ui.ChatScreen
import dev.taskdesk.mobile.ui.LocalPalette
import dev.taskdesk.mobile.ui.NewTaskScreen
import dev.taskdesk.mobile.ui.TaskActions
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
                val toast by store.toast.collectAsState()
                val folders by store.folders.collectAsState()
                val places by store.places.collectAsState()
                var newTask by rememberSaveable { mutableStateOf(false) }
                Box(Modifier.fillMaxSize()) {
                    when {
                        pairing == null -> PairScreen(onPair = store::pair)
                        newTask -> {
                            BackHandler { newTask = false }
                            NewTaskScreen(folders, places, sending, error, onBack = { newTask = false }, onStart = { pr, cwd, pl -> store.newTask(pr, cwd, pl) { newTask = false } })
                        }
                        open != null -> {
                            val id = open!!
                            BackHandler { store.open(null) }
                            ChatScreen(
                                tasks.firstOrNull { it.id == id }, events, sending, error,
                                cards = cardActions(id),
                                actions = TaskActions(
                                    later = { store.remind(id, it) },
                                    archive = { store.archive(id) },
                                    unarchive = { store.unarchive(id) },
                                    stop = { store.stop(id) },
                                    resume = { store.resume(id) },
                                    rename = { store.rename(id, it) },
                                ),
                                onBack = { store.open(null) },
                                onSend = store::reply,
                            )
                        }
                        else -> TaskListScreen(tasks, loaded, error, segment, store::setSegment, onOpen = store::open, onUnpair = store::unpair, onNew = { store.loadNewTask(); newTask = true })
                    }
                    toast?.let { t -> ToastBar(t, Modifier.align(Alignment.BottomCenter), onNext = { n -> store.toast.value = null; store.open(n) }, onDone = { if (store.toast.value === t) store.toast.value = null }) }
                }
            }
        }
    }

    private fun cardActions(id: String) = CardActions(
        pick = store::pick,
        explain = store::explain,
        remindOption = { card, i -> store.remindFrom(id, mapOf("askId" to card.id, "option" to i)) },
        remindStep = { i -> store.remindFrom(id, mapOf("step" to i)) },
        run = store::runCommand,
        next = store::next,
        todo = store::todo,
        archive = { store.archive(id) },
        openUrl = { url -> runCatching { startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url))) } },
    )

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

/** What just happened, for 6 s, with Undo (where the action has one) and Next task (the oldest in Needs you). */
@Composable
private fun ToastBar(t: Store.Toast, modifier: Modifier, onNext: (String) -> Unit, onDone: () -> Unit) {
    val p = LocalPalette.current
    LaunchedEffect(t.at) { delay(6_000); onDone() }
    Row(
        modifier.navigationBarsPadding().padding(start = 16.dp, end = 16.dp, bottom = 84.dp).fillMaxWidth()
            .heightIn(min = 52.dp).background(p.ink, RoundedCornerShape(12.dp)).padding(start = 16.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(t.text, color = p.onInk, modifier = Modifier.weight(1f))
        t.undo?.let { u -> TextButton(onClick = { u(); onDone() }) { Text("Undo", color = p.onInk) } }
        t.next?.let { n -> TextButton(onClick = { onNext(n) }) { Text("Next task", color = p.onInk) } }
    }
}
