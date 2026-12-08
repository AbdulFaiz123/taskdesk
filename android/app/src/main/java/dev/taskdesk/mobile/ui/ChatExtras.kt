package dev.taskdesk.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.Bots
import dev.taskdesk.mobile.RemindTimes
import dev.taskdesk.mobile.VoiceOutbox
import dev.taskdesk.mobile.api.BotStats
import dev.taskdesk.mobile.api.Place
import dev.taskdesk.mobile.api.TaskItem
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime

/** Which of the chat menu's entries a task gets (the iPhone's TaskDetailView rules). Pure, tested. */
object ChatMenu {
    /** "Compact session": a Claude session (Codex and Antigravity cannot), not incognito, while the agent is idle. */
    fun compacts(t: TaskItem): Boolean =
        (t.provider == null || t.provider == "claude") && t.incognito != true && !t.busy && t.status != "working" && t.status != "archived"

    /** "Runs on": the places but Auto, when there is a choice, never for an incognito task. */
    fun placesFor(t: TaskItem, places: List<Place>): List<Place> {
        if (t.incognito == true || t.status == "archived") return emptyList()
        val real = places.filterNot { it.isAuto }
        return if (real.size > 1) real else emptyList()
    }

    /** The place a task runs on now ("mac" = this machine, as on the server). */
    fun current(t: TaskItem): String = t.place ?: "mac"

    /** A Bot's four tiles (the iPhone's BotTiles): label and value; `warn` when the budget runs out. */
    data class Tile(val label: String, val value: String, val warn: Boolean = false)

    fun tiles(b: BotStats, now: Long = System.currentTimeMillis()): List<Tile> {
        val outcome = b.bot.metric?.text?.takeIf { it.isNotBlank() } ?: Bots.state(b)
        val shipped = if (b.shipped == 1) "1 PR" else "${b.shipped} PRs"
        val budget = if (b.budget > 0) b.budget else b.bot.budget
        val spend = if (budget > 0) "${money(b.spent)} / ${money(budget)}" else money(b.spent)
        val next = when {
            b.working -> "now"
            b.nextWake != null && b.nextWake > 0 -> RemindTimes.text(b.nextWake.toLong(), now)
            else -> "none"
        }
        return listOf(
            Tile("Outcome", outcome),
            Tile("Shipped", shipped),
            Tile("Spend", spend, warn = b.budgetState != "ok" && budget > 0),
            Tile("Next", next),
        )
    }

    private fun money(v: Double): String = if (v == Math.floor(v)) "$" + v.toLong() else "$" + String.format(java.util.Locale.ENGLISH, "%.2f", v)
}

/** A Bot's tiles at the top of its chat; a tap opens its work list. */
@Composable
fun BotTiles(b: BotStats, onOpen: () -> Unit) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().height(androidx.compose.foundation.layout.IntrinsicSize.Min).clickable(onClick = onOpen), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        ChatMenu.tiles(b).forEach { t ->
            Column(
                Modifier.weight(1f).fillMaxHeight().background(p.surface, RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(t.label, style = MaterialTheme.typography.labelSmall, color = p.inkFaint, maxLines = 1)
                Text(
                    t.value, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold,
                    color = if (t.warn) p.danger else p.ink, maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** Under a queued message (the agent has not read it yet): Send now (stop the turn and send it) and Cancel. */
@Composable
fun QueuedBar(sendingNow: Boolean, enabled: Boolean, onSendNow: () -> Unit, onCancel: () -> Unit) {
    val p = LocalPalette.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            "Queued", style = MaterialTheme.typography.labelSmall, color = p.inkMuted,
            modifier = Modifier.background(p.surfaceStrong, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp),
        )
        if (sendingNow) Text("Sending now…", style = MaterialTheme.typography.labelSmall, color = p.inkFaint, modifier = Modifier.padding(start = 6.dp))
        else {
            TextButton(onClick = onSendNow, enabled = enabled) { Text("Send now", style = MaterialTheme.typography.labelMedium) }
            TextButton(onClick = onCancel, enabled = enabled) { Text("Cancel", style = MaterialTheme.typography.labelMedium) }
        }
    }
}

/** A voice message this phone has not handed over yet: sending, or not sent with Retry and Delete. */
@Composable
fun OutboxBubble(item: VoiceOutbox.Item, onRetry: () -> Unit, onDelete: () -> Unit) {
    val p = LocalPalette.current
    val secs = item.seconds.toInt()
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        Column(Modifier.widthIn(max = 320.dp).background(p.bubble, RoundedCornerShape(16.dp)).padding(horizontal = 12.dp, vertical = 8.dp)) {
            Text("Voice message · ${secs / 60}:${"%02d".format(secs % 60)}", color = p.ink)
            if (item.typed.isNotBlank()) Text(item.typed, color = p.ink, maxLines = 4, overflow = TextOverflow.Ellipsis)
            if (item.failed == null) Row(verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(10.dp), color = p.inkFaint, strokeWidth = 1.5.dp)
                Text("  Sending…", style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
            } else Text("Not sent: ${item.failed}", style = MaterialTheme.typography.labelSmall, color = p.danger)
        }
        if (item.failed != null) Row {
            TextButton(onClick = onRetry) { Text("Retry") }
            TextButton(onClick = onDelete) { Text("Delete") }
        }
    }
}

/** Later › At…: a day, then a time; `onPick` gets the moment (ms). Days before today cannot be picked. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RemindAtDialog(onPick: (Long) -> Unit, onDismiss: () -> Unit) {
    val zone = ZoneId.systemDefault()
    val now = ZonedDateTime.now(zone)
    val todayUtc = now.toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    val dates = rememberDatePickerState(
        initialSelectedDateMillis = todayUtc,
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long) = utcTimeMillis >= todayUtc
        },
    )
    val later = now.plusHours(1)
    val time = rememberTimePickerState(initialHour = later.hour, initialMinute = 0, is24Hour = true)
    var day by remember { mutableStateOf<Long?>(null) }
    val p = LocalPalette.current
    if (day == null) DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = { TextButton(onClick = { day = dates.selectedDateMillis ?: todayUtc }) { Text("Next") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    ) { DatePicker(dates, showModeToggle = false) }
    else {
        val at = RemindTimes.at(day!!, time.hour, time.minute, zone)
        val past = at <= Instant.now().toEpochMilli()
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text("Back at") },
            text = {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    TimePicker(time)
                    Text(
                        if (past) "That time has passed." else "Back ${RemindTimes.text(at)}",
                        style = MaterialTheme.typography.bodySmall, color = if (past) p.danger else p.inkMuted,
                        modifier = Modifier.padding(top = 4.dp).height(20.dp),
                    )
                }
            },
            confirmButton = { TextButton(onClick = { onPick(at) }, enabled = !past) { Text("Set reminder") } },
            dismissButton = { TextButton(onClick = { day = null }) { Text("Back") } },
        )
    }
}
