package dev.taskdesk.mobile

import android.content.Context
import dev.taskdesk.mobile.api.json
import kotlinx.serialization.Serializable

/**
 * The reply box's text and its quote, saved per task on this phone, so they stay when you leave the task or the app
 * (also after the app was closed), like the iPhone's Drafts and QuoteDrafts. Kept in the app's own preferences (never
 * backed up, data_extraction_rules.xml); unpairing forgets them.
 */
object Drafts {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("drafts", 0)

    fun get(ctx: Context, taskId: String): String = prefs(ctx).getString("draft.$taskId", null).orEmpty()

    fun set(ctx: Context, taskId: String, text: String) {
        val e = prefs(ctx).edit()
        if (text.isEmpty()) e.remove("draft.$taskId") else e.putString("draft.$taskId", text)
        e.apply()
    }

    /** Text that was not sent goes back into the saved draft, in front of what is there (the task's screen may be closed). */
    fun restore(ctx: Context, taskId: String, text: String) = set(ctx, taskId, merge(text, get(ctx, taskId)))

    /** `back` in front of `now`, once: nothing changes when it is blank or already in the box. Pure, tested. */
    fun merge(back: String, now: String): String {
        val t = back.trim()
        if (t.isEmpty() || now.contains(t)) return now
        return if (now.isEmpty()) back else back + "\n\n" + now
    }

    /** The quote above the reply box: whose message, its excerpt and the message's id (to scroll to it). */
    @Serializable data class SavedQuote(val who: String, val excerpt: String, val eventId: String = "") {
        val quote: Quote get() = Quote(who, excerpt)
    }

    fun quote(ctx: Context, taskId: String): SavedQuote? =
        prefs(ctx).getString("quote.$taskId", null)?.let { runCatching { json.decodeFromString(SavedQuote.serializer(), it) }.getOrNull() }

    fun setQuote(ctx: Context, taskId: String, q: SavedQuote?) {
        val e = prefs(ctx).edit()
        if (q == null) e.remove("quote.$taskId") else e.putString("quote.$taskId", json.encodeToString(SavedQuote.serializer(), q))
        e.apply()
    }

    /** Unpairing: every draft goes. */
    fun clear(ctx: Context) { prefs(ctx).edit().clear().apply() }
}
