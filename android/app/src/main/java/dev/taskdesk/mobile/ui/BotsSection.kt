package dev.taskdesk.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.Bots
import dev.taskdesk.mobile.api.BotStats

/** The Bots section under Active (read only, GET /api/bots); a tap opens the Bot's chat. */
fun LazyListScope.botsSection(bots: List<BotStats>, onOpen: (String) -> Unit) {
    if (bots.isEmpty()) return
    val groups = Bots.groups(bots)
    item(key = "bots-h") { SectionHead("Bots") }
    groups.forEach { (name, list) ->
        if (name.isNotEmpty() && groups.size > 1) item(key = "bots-g-$name") { SubHead(name) }
        items(list, key = { "bot-" + it.id }) { b ->
            BotRow(b) { onOpen(b.id) }
            HorizontalDivider(color = LocalPalette.current.line, modifier = Modifier.padding(start = 64.dp))
        }
    }
}

@Composable
private fun SectionHead(text: String) {
    Text(text, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, color = LocalPalette.current.ink, modifier = Modifier.padding(start = 16.dp, top = 24.dp, bottom = 4.dp))
}

@Composable
private fun SubHead(text: String) {
    Text(text, style = MaterialTheme.typography.labelMedium, color = LocalPalette.current.inkFaint, modifier = Modifier.padding(start = 16.dp, top = 8.dp, bottom = 2.dp))
}

@Composable
private fun BotRow(b: BotStats, onClick: () -> Unit) {
    val p = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().background(if (LocalOpenTask.current == b.id) p.bubble else androidx.compose.ui.graphics.Color.Transparent)
            .clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // A drawn glyph face (the web's BotFace.tsx) shows as the name's initial in its color, without a tile.
        val text = dev.taskdesk.mobile.BotRules.faceText(b.bot.face)
        val tint = dev.taskdesk.mobile.BotRules.glyphColor(b.bot.face)
        Box(Modifier.size(36.dp).then(if (text.isEmpty() && b.bot.face.isNotBlank()) Modifier else Modifier.background(p.surfaceStrong, CircleShape)), contentAlignment = Alignment.Center) {
            Text(text.ifBlank { b.bot.name.take(1).uppercase() }, style = MaterialTheme.typography.titleMedium, fontWeight = if (text.isEmpty()) FontWeight.Bold else null, color = tint?.let { androidx.compose.ui.graphics.Color(it) } ?: androidx.compose.ui.graphics.Color.Unspecified)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(b.bot.name.ifBlank { b.title }, fontWeight = FontWeight.Medium, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val state = Bots.state(b)
            Text(
                state,
                style = MaterialTheme.typography.labelSmall,
                color = when { b.needsYou -> p.ink; b.stuck != null -> p.danger; b.working -> p.live; else -> p.inkFaint },
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
        if (b.channel == null && b.budget > 0) {
            Text(
                "$" + "%.0f".format(b.spent) + " / $" + "%.0f".format(b.budget),
                style = MaterialTheme.typography.labelSmall,
                color = if (b.budgetState == "ok") p.inkFaint else p.danger,
            )
        }
    }
}
