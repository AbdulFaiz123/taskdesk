package dev.taskdesk.mobile.push

/** The kinds of notifications, as server/push.ts `NOTIFY_KINDS` names them (iPhone: `Push.kinds` in
 *  ios/Taskdesk/Push.swift). Each can be turned off on its own; the server gets the ones off as `off`. */
object NotifyKinds {
    data class Kind(val id: String, val title: String, val detail: String)

    val all = listOf(
        Kind("question", "Questions", "A task asks you something or waits for your reply"),
        Kind("approval", "Approvals", "Fingerprint or face requests: protected accounts, your computer, logins, cards, SMS codes, passkeys"),
        Kind("done", "Done", "A task finished and shows its result"),
        Kind("problem", "Errors and limits", "A task stopped with an error or hit a usage limit"),
        Kind("reminder", "Back from Later", "A task you put away comes back"),
        Kind("todo", "To-do reminders", "A reminder you set on a to-do"),
        Kind("account", "Logins and handovers", "A login or connector broke, a Bot is handed over to you"),
    )

    /** What the server gets as `off`: known kinds only, in the server's order. */
    fun offList(off: Set<String>): List<String> = all.map { it.id }.filter { it in off }

    /** `muted` for the server: the app's own switch is off, or Android does not let the app show notifications. */
    fun muted(enabled: Boolean, osAllowed: Boolean) = !enabled || !osAllowed

    /** The Settings row's hint: off, a problem, or how many kinds come. */
    fun summary(built: Boolean, osAllowed: Boolean, enabled: Boolean, off: Set<String>): String {
        if (!built) return "Not in this build"
        if (!osAllowed) return "Off in Android settings"
        if (!enabled) return "Off"
        val n = offList(off).size
        return if (n == 0) "All" else "${all.size - n} of ${all.size}"
    }

    /** What the test button shows, from POST /api/push/test (null: Taskdesk did not answer). */
    fun testResult(sent: Int?, configured: Boolean?): String = when {
        sent == null -> "Taskdesk is not reachable."
        configured == false -> "Taskdesk cannot reach this phone: no Firebase key and no push relay. Its admin sets the key, or leaves TASKDESK_PUSH_RELAY on."
        sent > 0 -> "Sent. It arrives in a few seconds."
        else -> "Not sent: no phone registered or Firebase refused it. See the Taskdesk log."
    }
}
