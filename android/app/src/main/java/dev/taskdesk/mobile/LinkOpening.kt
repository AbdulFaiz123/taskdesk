package dev.taskdesk.mobile

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import kotlinx.coroutines.flow.MutableStateFlow

/**
 * Where a web link opens (Settings › Behavior › Open links), like ios/Taskdesk/InAppBrowser.swift: the default browser
 * (default) or a Custom Tab over the app, with an X at the top to close it again. Every link of a card and a message
 * follows it (the root's `LocalUriHandler` in MainActivity); holding a link chip on a card opens it the other way once.
 * And the Quick link: one page a tap away in the task list's bar, always in a Custom Tab (it keeps its sign-ins).
 */
object LinkOpening {
    val inApp = MutableStateFlow(false)
    val quickLink = MutableStateFlow("")

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("behavior", 0)

    fun load(ctx: Context) {
        val p = prefs(ctx)
        inApp.value = p.getBoolean("linksInApp", false)
        quickLink.value = p.getString("quickLink", "").orEmpty()
    }

    fun setInApp(ctx: Context, on: Boolean) { inApp.value = on; prefs(ctx).edit().putBoolean("linksInApp", on).apply() }
    fun setQuickLink(ctx: Context, s: String) { quickLink.value = s; prefs(ctx).edit().putString("quickLink", s).apply() }

    /** Opens a link the set way (or `inApp` for once); only web pages go into a Custom Tab. */
    fun open(ctx: Context, url: String, inApp: Boolean = this.inApp.value) {
        val i = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        if (inApp && SettingsRules.isWeb(url)) {
            // The Custom Tabs protocol without the library: the session extra (a null binder) asks the browser for a tab
            // over this app; a browser without Custom Tabs simply opens the page.
            i.putExtras(Bundle().apply { putBinder("android.support.customtabs.extra.SESSION", null) })
            i.putExtra("android.support.customtabs.extra.SHARE_MENU_ITEM", true)
        }
        if (ctx !is Activity) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { ctx.startActivity(i) }
    }
}
