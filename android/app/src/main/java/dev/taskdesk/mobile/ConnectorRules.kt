package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.AccountUsage
import dev.taskdesk.mobile.api.LoginBroken
import dev.taskdesk.mobile.api.LoginConnector
import dev.taskdesk.mobile.api.LoginSecret
import dev.taskdesk.mobile.api.LoginsPage
import dev.taskdesk.mobile.api.PersonItem
import dev.taskdesk.mobile.api.TaskItem

/**
 * Settings › Access › Connectors (server/logins.ts): the rules of the iPhone's LoginsView.swift, written again here.
 * Everything your agents use on the server, grouped by how it signs in, and the one action that fixes each row.
 */
object ConnectorRules {
    /** A group of the page: its id (LoginConnector.group), title and one line of what it is. */
    data class Group(val id: String, val title: String, val about: String)

    val groups = listOf(
        Group("login", "Browser logins", "You signed in once in the browser; the server renews the login by itself. When one breaks: Sign in again."),
        Group("key", "API keys", "Sign in with a key you made at the service. When it expires or was revoked: Replace key, with a new one from the service."),
        Group("account", "Google and Microsoft accounts", "The connector keeps the account's sign-in on the server. When it runs out, an agent signs in again and sends you the link."),
        Group("server", "Without sign-in", "Run on the server and need no login."),
    )

    /** What a button does: sign a connector in again, or store a new value for a key (`add`: it is not stored yet). */
    sealed class Action(val label: String) {
        class SignIn(val name: String) : Action("Sign in again")
        class Key(val secret: LoginSecret, label: String, val add: Boolean = false) : Action(label)
    }

    fun keysOf(c: LoginConnector): List<String> = c.keys.orEmpty()
    fun stored(id: String, page: LoginsPage): LoginSecret? = page.secrets.firstOrNull { it.id == id }
    fun keyName(id: String): String = id.removePrefix("taskdesk/")

    /** A key the connector needs that is not stored yet: "Add key" stores it under that name. */
    fun missingSecret(id: String): LoginSecret {
        val parts = id.split('/', limit = 2)
        return LoginSecret(service = if (parts.size == 2) parts[0] else "taskdesk", name = parts.last())
    }

    /** Keys no "API keys" connector shows already: the "Other keys" section. */
    fun otherKeys(page: LoginsPage): List<LoginSecret> {
        val shown = page.connectors.filter { it.group == "key" }.flatMap { it.keys.orEmpty() }.toSet()
        return page.secrets.filter { it.id !in shown }
    }

    fun isBad(c: LoginConnector, page: LoginsPage): Boolean =
        !c.ok || page.broken.any { it.id == "connector:${c.name}" } || keysOf(c).any { stored(it, page)?.check?.ok == false }

    /** Taskdesk's own key to the connectors: listed, never replaced from the phone. */
    fun isGateway(s: LoginSecret): Boolean = s.service == "taskdesk" && s.name == "TASKDESK_KIT_GATEWAY_TOKEN"

    /** The one button that fixes a broken item, right in "Needs you". */
    fun fix(b: LoginBroken, page: LoginsPage): Action? {
        if (b.kind == "secret") return page.secrets.firstOrNull { "secret:${it.id}" == b.id }?.let { Action.Key(it, "Replace") }
        val c = page.connectors.firstOrNull { "connector:${it.name}" == b.id } ?: return null
        if (c.canLogin) return Action.SignIn(c.name)
        keysOf(c).firstOrNull { stored(it, page) == null }?.let { return Action.Key(missingSecret(it), "Add key", add = true) }
        return keysOf(c).firstNotNullOfOrNull { stored(it, page) }?.let { Action.Key(it, "Replace") }
    }

    /** A connector row's actions: the button itself when there is one clear action, else a menu (⋯). */
    data class RowActions(val primary: Action?, val menu: List<Action>)

    fun rowActions(c: LoginConnector, page: LoginsPage): RowActions {
        val keys = if (c.group == "key") keysOf(c) else emptyList()
        if (!c.canLogin && keys.isEmpty()) return RowActions(null, emptyList())
        val keyActions = keys.map { k ->
            val s = stored(k, page)
            Action.Key(s ?: missingSecret(k), if (keys.size > 1) "Replace ${keyName(k)}" else "Replace key", add = s == null)
        }
        return when {
            keys.isEmpty() -> RowActions(Action.SignIn(c.name), emptyList())
            !c.canLogin && keys.size == 1 -> RowActions(keyActions[0], emptyList())
            isBad(c, page) && c.canLogin -> RowActions(Action.SignIn(c.name), keyActions)
            else -> RowActions(null, (if (c.canLogin) listOf<Action>(Action.SignIn(c.name)) else emptyList()) + keyActions)
        }
    }

    /** The line under a connector. `ago`: an ISO time as "5 minutes ago". */
    fun sub(c: LoginConnector, page: LoginsPage, ago: (String) -> String): String {
        page.broken.firstOrNull { it.id == "connector:${c.name}" }?.let { if (c.ok) return it.reason }
        when (c.state) {
            "error" -> return "Sign-in broken: " + (c.error?.replaceFirst(Regex("^[^:]*: "), "") ?: "the last renewal failed")
            "expired" -> return "Sign-in expired"
            "needs-login" -> return "Not signed in on the server"
        }
        return when (c.group) {
            "login" -> c.refreshedAt?.let { "Renews itself · renewed ${ago(it)}" } ?: "Logged in · renews itself"
            "key" -> {
                val keys = keysOf(c)
                if (keys.isEmpty()) "Uses a key" else keys.joinToString(", ") { k ->
                    val s = stored(k, page) ?: return@joinToString "${keyName(k)}: missing"
                    val ch = s.check
                    val ok = ch?.ok ?: return@joinToString keyName(k)
                    "${keyName(k)} · ${if (ok) "works" else "failed"} ${ago(ch.at)}"
                }
            }
            "account" -> c.email ?: "Account on the server"
            else -> "Runs on the server"
        }
    }

    /** The line under a stored key. */
    fun sub(s: LoginSecret, ago: (String) -> String): String {
        val stored = s.updatedAt?.let { "Stored ${ago(it)}" } ?: "Stored"
        val c = s.check ?: return stored
        val r = when (c.ok) { true -> "works"; false -> "failed" + (c.detail?.let { " ($it)" } ?: ""); null -> "not checked" }
        return "$stored · checked ${ago(c.at)}: $r"
    }

    /** The note after a key was replaced. */
    fun replacedNote(s: LoginSecret, ok: Boolean?, detail: String?): String =
        s.label + " replaced" + when (ok) { true -> " and checked: works."; false -> ", but the check failed: ${detail.orEmpty()}"; null -> "." }

    /** The note after the sign-in page sent the browser back (taskdesk://logins?connectorLogin=…&ok=1 or &error=…). */
    fun returnNote(name: String, ok: Boolean, error: String?): String =
        if (ok) "$name: signed in again. Your sessions use it from their next turn."
        else "$name: ${error?.takeIf { it.isNotBlank() } ?: "the sign-in did not finish"}"
}

/** The account switcher (the iPhone's AccountSwitchView): which accounts it lists and what each one offers. */
object AccountRules {
    /** The accounts this person may use, in the server's order. */
    fun shown(list: List<AccountUsage>): List<AccountUsage> =
        list.filter { it.mayUse != false }.sortedBy { it.rank ?: Int.MAX_VALUE }

    private fun rejected(a: AccountUsage) = a.effectiveState().let { it == "rejected" || it == "no-token" }

    /** "Use this account": every account but the one in use and one whose login Claude refused. */
    fun canUse(a: AccountUsage): Boolean = a.active != true && !rejected(a)

    /** "Sign in again" (Taskdesk's automatic re-login): a known account whose login Claude refused. */
    fun canRelogin(a: AccountUsage): Boolean = a.id != null && rejected(a)

    fun stateLabel(a: AccountUsage): String = when (a.effectiveState()) {
        "limited" -> "Limited"; "problem" -> "Skipped"; "rejected" -> "Token rejected"; "no-token" -> "No token"
        else -> if (a.active == true) "In use" else "OK"
    }

    fun lede(login: Boolean): String =
        if (login) "The Claude login expired. Sign it in again or use another account, then reply to go on."
        else "The Claude account hit its usage limit. Use another account and the task goes on."

    /** The chat's row of a task that waits on a limit (pending "limit"), with its button. */
    fun limitRow(login: Boolean): Pair<String, String> =
        if (login) "The Claude login expired. Sign in again (or switch the account), then reply to go on." to "Sign in again"
        else "The Claude account hit its usage limit. Switch the account and the task goes on." to "Switch account"
}

/** The people on a shared server (GET /api/people): owner and author names, as the iPhone's Store does. */
object PeopleRules {
    /** A person's name by id; a person the server does not list: the id with a capital letter. */
    fun name(id: String, people: Map<String, PersonItem>): String =
        people[id]?.name ?: id.replaceFirstChar { it.uppercase() }

    /** The owner of a teammate's task (null for my own tasks and in single-user Taskdesk). */
    fun teammate(t: TaskItem, v: Viewer, people: Map<String, PersonItem>): PersonItem? {
        val o = t.owner ?: return null
        if (!v.multiplayer || o == v.person) return null
        return people[o] ?: PersonItem(o, name(o, people))
    }
}
