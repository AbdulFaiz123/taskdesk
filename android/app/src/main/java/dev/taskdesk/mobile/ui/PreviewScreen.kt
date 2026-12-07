package dev.taskdesk.mobile.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import dev.taskdesk.mobile.Demo
import dev.taskdesk.mobile.Previews
import dev.taskdesk.mobile.api.TaskItem

/** The chat's Previews button: one page opens at once, several show a list (newest first) to pick from. */
@Composable
fun PreviewsButton(previews: List<TaskItem.PreviewRef>, onOpen: (TaskItem.PreviewRef) -> Unit) {
    if (previews.isEmpty()) return
    val p = LocalPalette.current
    var menu by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { if (previews.size == 1) onOpen(previews[0]) else menu = true }) {
            Icon(Glyphs.Preview, if (previews.size == 1) "Open the preview" else "Previews (${previews.size})")
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            Text("Previews", style = MaterialTheme.typography.labelMedium, color = p.inkFaint, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
            val now = System.currentTimeMillis().toDouble()
            previews.forEach { pv ->
                DropdownMenuItem(
                    leadingIcon = { Icon(Glyphs.Preview, null, tint = p.inkMuted) },
                    text = {
                        Column {
                            Text(Previews.nameOf(pv.url, pv.label), color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                listOf(Previews.whereOf(pv.url), Previews.ago(pv.at, now)).filter { it.isNotBlank() }.joinToString(" · "),
                                style = MaterialTheme.typography.labelSmall, color = p.inkFaint, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            )
                        }
                    },
                    onClick = { menu = false; onOpen(pv) },
                )
            }
        }
    }
}

/**
 * One page of the preview, full screen (web/Artifact.tsx on the desktop): a task's file from Taskdesk itself
 * (`/preview/…` on the phone listener, no token needed), a tailnet page or claude.ai in a WebView; a page on the
 * person's computer (localhost) only says so. Back goes back in the page first.
 */
@SuppressLint("SetJavaScriptEnabled")
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PreviewScreen(preview: TaskItem.PreviewRef, base: String, demo: Boolean, mesh: Boolean = false, onClose: () -> Unit) {
    val p = LocalPalette.current
    val ctx = LocalContext.current
    val kind = Previews.kindOf(preview.url)
    // The demo has no server: its task files are pages of the app itself.
    val demoHtml = if (demo && kind == Previews.Kind.TASK_FILE) Demo.previewHtml(preview.url) else null
    val start = if (demoHtml != null) Demo.PREVIEW_BASE + preview.url else Previews.resolve(preview.url, base, mesh)
    var title by remember(preview.url) { mutableStateOf("") }
    var current by remember(preview.url) { mutableStateOf(start) }
    var canBack by remember { mutableStateOf(false) }
    var canForward by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<String?>(null) }
    var menu by remember { mutableStateOf(false) }

    val web = remember(preview.url) {
        if (start == null) null else WebView(ctx).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.loadWithOverviewMode = true
            settings.useWideViewPort = true
            settings.builtInZoomControls = true
            settings.displayZoomControls = false
            webChromeClient = object : WebChromeClient() {
                override fun onReceivedTitle(view: WebView, t: String?) { title = t.orEmpty() }
            }
            webViewClient = object : WebViewClient() {
                // http(s) stays in the preview; mail, phone and app links go to the app that handles them.
                override fun shouldOverrideUrlLoading(view: WebView, r: WebResourceRequest): Boolean {
                    val scheme = r.url.scheme?.lowercase()
                    if (scheme == "http" || scheme == "https") return false
                    runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, r.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    return true
                }
                override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) { loading = true; failed = null }
                override fun onPageFinished(view: WebView, url: String?) { loading = false }
                override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                    current = url ?: current
                    canBack = view.canGoBack()
                    canForward = view.canGoForward()
                }
                override fun onReceivedError(view: WebView, r: WebResourceRequest, error: WebResourceError) {
                    if (r.isForMainFrame) { failed = error.description?.toString().orEmpty().ifBlank { "error ${error.errorCode}" }; loading = false }
                }
            }
            if (demoHtml != null) loadDataWithBaseURL(start, demoHtml, "text/html", "utf-8", null) else loadUrl(start)
        }
    }
    DisposableEffect(web) { onDispose { web?.apply { stopLoading(); destroy() } } }
    BackHandler { if (web?.canGoBack() == true) web.goBack() else onClose() }

    // What "Open in browser" and Share give: the page shown now (the agent's page for one on the computer).
    val shareUrl = (current?.takeUnless { demoHtml != null } ?: start ?: preview.url)
    val heading = title.takeIf { it.isNotBlank() && it != current && !it.startsWith("http") } ?: Previews.nameOf(preview.url, preview.label)

    Scaffold(
        containerColor = p.bg,
        topBar = {
            TopAppBar(
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.Filled.Close, "Close") } },
                title = {
                    Column {
                        Text(heading, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleMedium)
                        // The agent's page names its file (a task's file) or host; a page the person went on to, its host.
                        Text(Previews.whereOf(if (start != null && current != null && Previews.away(current, start)) current!! else preview.url), maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
                    }
                },
                actions = {
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Filled.MoreVert, "More") }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            if (demoHtml == null && (kind == Previews.Kind.TASK_FILE || kind == Previews.Kind.WEB)) {
                                DropdownMenuItem(text = { Text("Open in browser") }, onClick = {
                                    menu = false
                                    runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(shareUrl))) }
                                })
                            }
                            DropdownMenuItem(text = { Text("Share") }, onClick = {
                                menu = false
                                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, shareUrl).putExtra(Intent.EXTRA_SUBJECT, heading)
                                runCatching { ctx.startActivity(Intent.createChooser(send, null)) }
                            })
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
            )
        },
        bottomBar = {
            if (web != null) Column(Modifier.navigationBarsPadding()) {
                HorizontalDivider(color = p.line)
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), horizontalArrangement = Arrangement.SpaceEvenly) {
                    IconButton(onClick = { web.goBack() }, enabled = canBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") }
                    IconButton(onClick = { web.goForward() }, enabled = canForward) { Icon(Icons.AutoMirrored.Filled.ArrowForward, "Forward") }
                    IconButton(onClick = { failed = null; web.reload() }) { Icon(Icons.Filled.Refresh, "Reload") }
                    // Back to the page the agent opened, once the person went elsewhere.
                    IconButton(
                        onClick = { if (demoHtml != null) web.loadDataWithBaseURL(start, demoHtml, "text/html", "utf-8", null) else start?.let(web::loadUrl) },
                        enabled = start != null && Previews.away(current, start),
                    ) { Icon(Icons.Filled.Home, "Back to the page the agent opened") }
                }
            }
        },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize()) {
            if (web == null) {
                Note(
                    if (kind == Previews.Kind.ON_COMPUTER) "This page runs on your computer; open it there." else if (mesh && kind == Previews.Kind.TASK_FILE) Previews.VIA_NETWORK else "This page can't be shown here.",
                    preview.url,
                )
            } else {
                AndroidView(factory = { web }, modifier = Modifier.fillMaxSize())
                if (loading) LinearProgressIndicator(Modifier.fillMaxWidth().align(Alignment.TopCenter), color = p.inkMuted, trackColor = p.surfaceStrong)
                failed?.let { why ->
                    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            if (kind == Previews.Kind.TASK_FILE) "This file did not load ($why). Is your Taskdesk reachable?" else "This page did not load ($why).",
                            color = p.ink, textAlign = TextAlign.Center,
                        )
                        TextButton(onClick = { failed = null; web.reload() }) { Text("Reload") }
                    }
                }
            }
        }
    }
}

@Composable
private fun Note(text: String, url: String) {
    val p = LocalPalette.current
    Column(Modifier.fillMaxSize().padding(32.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(Glyphs.Preview, null, tint = p.inkFaint, modifier = Modifier.padding(bottom = 12.dp))
        Text(text, color = p.ink, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyLarge)
        Text(url, color = p.inkFaint, textAlign = TextAlign.Center, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 8.dp))
    }
}
