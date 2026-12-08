package dev.taskdesk.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.BugReports
import dev.taskdesk.mobile.LinkOpening
import dev.taskdesk.mobile.LiveText
import dev.taskdesk.mobile.Pairing
import dev.taskdesk.mobile.SettingsRules
import dev.taskdesk.mobile.TaskdeskApp
import dev.taskdesk.mobile.api.AccountUsage
import dev.taskdesk.mobile.api.BugReportsPage
import dev.taskdesk.mobile.api.Me
import dev.taskdesk.mobile.api.ProviderUsage
import dev.taskdesk.mobile.push.Push

class SettingsActions(
    val autoNext: (Boolean) -> Unit,
    val workingChip: (Boolean) -> Unit,
    val voice: (Boolean) -> Unit,
    val refreshUsage: () -> Unit,
    val unpair: () -> Unit,
    val reportBug: () -> Unit = {},
    val bugOffers: (Boolean) -> Unit = {},
    /** A report taken to GitHub: its task opens. */
    val openTask: (String) -> Unit = {},
    val protected: (() -> Unit)? = null,
    val computer: (() -> Unit)? = null,
    /** Settings › Usage of the web: what the work cost (UsageReportScreen). */
    val usageReport: (() -> Unit)? = null,
    /** Add a Claude account or a provider key (AddAccountScreen); a shared server or a single computer (Me.addsAccounts). */
    val addAccount: (() -> Unit)? = null,
    /** Settings › Devices and places (DevicesScreen). */
    val devices: (() -> Unit)? = null,
    /** Settings › Notifications (NotificationsScreen): this phone's switch and one per kind. */
    val notifications: (() -> Unit)? = null,
    /** Loads the Usage page's numbers (Store.loadUsage without a check). */
    val loadUsage: () -> Unit = {},
    /** Shared server: Access › Connectors (ConnectorsScreen), with how many logins or keys need the person. */
    val connectors: (() -> Unit)? = null,
    val brokenLogins: Int = 0,
    /** The account switcher (AccountSwitchScreen): put another Claude account first. */
    val switchAccount: (() -> Unit)? = null,
)

/** Which page of Settings is open (Usage, Behavior, Notifications, Bug reports); it stays while another tab is open. */
object SettingsNav {
    var page by mutableStateOf<String?>(null)
}

/**
 * Settings, in the order and with the words of the iPhone's SettingsView (ios/Taskdesk/NewTaskView.swift): Usage,
 * Behavior (with a summary), Access, Devices and places, Your computer, Dictation, Notifications, Bug reports, the paired
 * server and Unpair. Usage, Behavior, Notifications and the reported bugs are pages of their own.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    me: Me?,
    autoNext: Boolean,
    accounts: List<AccountUsage>,
    providers: List<ProviderUsage>,
    server: String,
    offline: Boolean,
    usageRefreshing: Boolean,
    actions: SettingsActions,
    bugReports: BugReportsPage? = null,
    pairing: Pairing? = null,
    /** Your computer's connection (the row's hint); null: not known. */
    computerOnline: Boolean? = null,
) {
    val page = SettingsNav.page
    if (page != null) {
        val close = { SettingsNav.page = null }
        BackHandler { close() }
        when (page) {
            "usage" -> UsagePage(me, accounts, providers, offline, usageRefreshing, actions, close)
            "behavior" -> BehaviorPage(me, autoNext, offline, bugReports, actions, close)
            "bugs" -> BugReportsListPage(bugReports?.reports.orEmpty(), actions.openTask, close)
            else -> close()
        }
        return
    }
    val p = LocalPalette.current
    val ctx = LocalContext.current
    var unpairing by remember { mutableStateOf(false) }
    val demo = pairing?.isDemo ?: server.contains(dev.taskdesk.mobile.Demo.HOST)
    val linksInApp by LinkOpening.inApp.collectAsState()
    val chatFullWidth by dev.taskdesk.mobile.Wide.fullWidth(androidx.compose.ui.platform.LocalContext.current).collectAsState()
    val pushOn by Push.enabled.collectAsState()
    val pushOff by Push.off.collectAsState()
    val liveLang by LiveText.language.collectAsState()
    val systemOn = rememberSystemNotifications()
    val isServer = me?.multiplayer == true
    Scaffold(
        containerColor = p.bg,
        topBar = { TopAppBar(title = { Text("Settings", fontWeight = FontWeight.SemiBold) }, colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg)) },
    ) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize()) {
            item { Spacer8() }
            item { SettingsRow("Usage", onClick = { SettingsNav.page = "usage" }) }

            group(footer = "How Taskdesk acts for you: cards, the list, questions, links.") {
                item {
                    SettingsRow("Behavior", value = SettingsRules.behaviorSummary(autoNext, me?.workingChip == true, me?.voice == false, linksInApp, chatFullWidth), onClick = { SettingsNav.page = "behavior" })
                }
            }

            if (actions.connectors != null || actions.protected != null) {
                item { Head("Access") }
                actions.connectors?.let { c ->
                    item { SettingsRow("Connectors", value = actions.brokenLogins.takeIf { it > 0 }?.let { if (it == 1) "1 needs you" else "$it need you" }, onClick = c) }
                }
                actions.protected?.let { v -> item { SettingsRow("Protected", onClick = v) } }
                item {
                    SetFoot(listOfNotNull(
                        "Connectors: everything your agents use on the server (mail, payments, code), by how it signs in. Fix a login or replace a key there.".takeIf { actions.connectors != null },
                        "Protected: your private accounts, website logins and SMS codes. Nothing reaches them without your fingerprint or face.".takeIf { actions.protected != null },
                    ).joinToString(" "))
                }
            }

            actions.devices?.let { d ->
                group(footer = "Your computers and phones on the Taskdesk network: add one with a code, remove one. And the places where agents run.") {
                    item { SettingsRow("Devices and places", onClick = d) }
                }
            }

            actions.computer?.let { c ->
                group(footer = "Connection, Run on my computer without asking, and the Computer guard: pairing this phone with your computer and its approvals.") {
                    item { SettingsRow("Your computer", value = computerOnline?.let { if (it) "Connected" else "Offline" }, onClick = c) }
                }
            }

            if (me?.voice != false) {
                item { Head("Dictation") }
                item { LanguageRow(liveLang) { LiveText.set(ctx, it) } }
                item { SetFoot("What you say is transcribed and cleaned up ${if (isServer) "on the server" else "in Taskdesk"}. While you speak, this phone shows a quick preview in this language; the final text replaces it.") }
            }

            group(footer = "Which notifications reach this phone: questions, approvals, done, errors and more, each on its own.") {
                item {
                    SettingsRow("Notifications", value = dev.taskdesk.mobile.push.NotifyKinds.summary(TaskdeskApp.pushBuilt, systemOn, pushOn, pushOff), enabled = actions.notifications != null, onClick = { actions.notifications?.invoke() })
                }
            }

            item { Head("Bug reports") }
            item { SettingsRow("Report a bug", onClick = actions.reportBug) }
            if (bugReports != null) item { InfoRow("GitHub", BugReports.githubLine(bugReports.github)) }
            if (bugReports?.sending == false) item { InfoRow("Sending", "Off on your Taskdesk: reports stay there") }
            val reports = bugReports?.reports.orEmpty()
            if (reports.isNotEmpty()) item { SettingsRow("Show all reported bugs", value = "${reports.size}", onClick = { SettingsNav.page = "bugs" }) }
            item { SetFoot("A bug or an idea: best taken to GitHub, where an agent opens the issue and, when it can, the fix. Or sent privately to the Taskdesk team. You see what leaves before it does.") }

            if (demo) {
                item { Head("Demo") }
                item { Plain("The demo: sample tasks, nothing runs.") }
                item { SettingsRow("Leave the demo", danger = true, chevron = false, onClick = actions.unpair) }
                item { SetFoot("To use your own Taskdesk, leave the demo and pair with it: press ⇧I in Taskdesk on your computer and scan the code.") }
            } else {
                item { Head(if (isServer) "Paired server" else "Paired Taskdesk") }
                if (isServer && me?.name != null) item { InfoRow("Signed in as", me.name) }
                item { InfoRow("Address", pairing?.let { pr -> if (pr.mesh != null) "Taskdesk network · ${pr.host}" else pr.host } ?: server) }
                pairing?.takeIf { it.mesh == null }?.let { pr -> item { InfoRow("Port", pr.port.toString()) } }
                item { InfoRow("Status", if (offline) "Offline (view only)" else "Connected") }
                item {
                    val name = if (isServer) "the server" else "Taskdesk"
                    SetFoot(
                        if (pairing?.mesh != null) "The app reaches $name over the Taskdesk network, through its own connection in the app."
                        else "The app reaches $name over Tailscale. Keep Tailscale on, on this phone and where Taskdesk runs.",
                    )
                }
            }
            item { Spacer8() }
            item { SettingsRow("Privacy policy", chevron = false, onClick = { openPrivacy(ctx) }) }
            if (!demo) item { SettingsRow("Unpair", danger = true, chevron = false, onClick = { unpairing = true }) }
            item { Spacer8() }
        }
    }
    if (unpairing) AlertDialog(
        onDismissRequest = { unpairing = false },
        title = { Text("Unpair this phone?") },
        text = { Text("The phone forgets its Taskdesk. Pair it again with the link from the web app.") },
        confirmButton = { TextButton(onClick = { unpairing = false; actions.unpair() }) { Text("Unpair", color = p.danger) } },
        dismissButton = { TextButton(onClick = { unpairing = false }) { Text("Cancel") } },
    )
}

/** Live text's language: a row that opens the three choices. */
@Composable
private fun LanguageRow(current: String, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        SettingsRow("Live text", value = LiveText.name(current), onClick = { open = true }, chevron = false)
        DropdownMenu(open, onDismissRequest = { open = false }, modifier = Modifier.align(Alignment.TopEnd)) {
            LiveText.languages.forEach { (id, name) ->
                DropdownMenuItem(
                    text = { Text(name, fontWeight = if (id == current) FontWeight.SemiBold else null) },
                    onClick = { open = false; onPick(id) },
                )
            }
        }
    }
}

// Rows shared by Settings and its pages (SettingsPages.kt): one look, like the iPhone's grouped Form.

/** A group: its rows, then the footer's help text. */
internal fun LazyListScope.group(footer: String? = null, rows: LazyListScope.() -> Unit) {
    item { Spacer8() }
    rows()
    if (footer != null) item { SetFoot(footer) }
}

@Composable
internal fun Spacer8() = Box(Modifier.size(8.dp))

@Composable
internal fun Head(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.labelLarge, color = LocalPalette.current.inkFaint, modifier = modifier.padding(start = 16.dp, top = 24.dp, bottom = 6.dp))
}

/** The help under a group. */
@Composable
internal fun SetFoot(text: String) {
    HelpText(text, Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 4.dp))
}

@Composable
internal fun Plain(text: String) {
    Text(text, color = LocalPalette.current.ink, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp))
}

/** A row that opens something: its title, a short state on the right (`value`) and a chevron. */
@Composable
internal fun SettingsRow(title: String, value: String? = null, danger: Boolean = false, chevron: Boolean = true, enabled: Boolean = true, onClick: () -> Unit) {
    val p = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onClick).padding(start = 16.dp, end = 12.dp, top = 14.dp, bottom = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, color = if (danger) p.danger else if (enabled) p.ink else p.inkFaint, modifier = if (value == null) Modifier.weight(1f) else Modifier)
        if (value != null) Text(
            value, style = MaterialTheme.typography.bodySmall, color = p.inkFaint, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.End,
            modifier = Modifier.weight(1f).padding(start = 12.dp),
        )
        if (chevron) Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = p.inkFaint, modifier = Modifier.padding(start = 4.dp).size(20.dp))
    }
}

@Composable
internal fun SwitchRow(title: String, sub: String?, on: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, color = p.ink)
            if (sub != null) Text(sub, style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
        }
        Switch(checked = on, onCheckedChange = onChange, enabled = enabled, colors = tdSwitchColors())
    }
}

/** A line that only says how something is (no action). */
@Composable
internal fun InfoRow(title: String, value: String) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, color = p.ink, modifier = Modifier.padding(end = 12.dp))
        Text(value, style = MaterialTheme.typography.bodySmall, color = p.inkFaint, modifier = Modifier.weight(1f), textAlign = TextAlign.End)
    }
}


@Composable
internal fun Divider() = HorizontalDivider(color = LocalPalette.current.line, modifier = Modifier.padding(start = 16.dp))

/** A page of Settings: the back arrow, its title, and its content at a readable width on a wide screen. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SettingsPage(title: String, onBack: () -> Unit, actions: @Composable () -> Unit = {}, content: @Composable (androidx.compose.foundation.layout.PaddingValues) -> Unit) {
    val p = LocalPalette.current
    Scaffold(
        containerColor = p.bg,
        topBar = {
            TopAppBar(
                title = { Text(title, fontWeight = FontWeight.SemiBold) },
                navigationIcon = { androidx.compose.material3.IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = { actions() },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
            )
        },
    ) { pad ->
        Box(Modifier.fillMaxSize().background(p.bg), contentAlignment = Alignment.TopCenter) {
            Box(Modifier.widthIn(max = 720.dp).fillMaxWidth()) { content(pad) }
        }
    }
}
