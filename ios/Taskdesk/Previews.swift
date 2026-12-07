import SwiftUI
import UIKit
import WebKit

// The preview on the phone: the pages an agent opened "in the preview next to the chat" (`ui` open_artifact). The
// server keeps them on the task (`previews`, newest first, at most 8; server/store.ts addPreview); the desktop app
// shows them in its pane (web/Artifact.tsx, web/Previews.tsx). Here a toolbar button in the chat opens them full
// screen in a web view: the one page, or a list when there are several.
//
// Where a page can load from the phone (`PreviewLink.resolve`, tested in PreviewLinkTests):
// - `/preview/<token>/…`: a task's files Taskdesk serves itself (server/preview.ts), from the phone listener's own
//   address; the listener serves /preview/ without the bearer token (a web view cannot add it to a page's pictures).
//   On the Taskdesk network (MeshNet.swift) the requests must carry the node's per-start secret, which a web view
//   cannot add either: such a page shows a note instead of a broken view.
// - an https page (a tailnet host, claude.ai): straight in the web view.
// - localhost / 127.0.0.1: runs on the person's computer, out of the phone's reach: a note.

struct TaskPreview: Codable, Equatable, Hashable {
    var url: String
    var label: String
    var at: Double

    init(url: String, label: String, at: Double) { self.url = url; self.label = label; self.at = at }
    private enum CodingKeys: String, CodingKey { case url, label, at }
    /// Lenient: a row without a label or time still reads (a bad row must never fail the whole task list).
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        url = try c.decode(String.self, forKey: .url)
        label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? ""
        at = (try? c.decodeIfPresent(Double.self, forKey: .at)) ?? 0
    }
}

enum PreviewLink: Equatable {
    /// Loads in the web view.
    case web(URL)
    /// Cannot load on the phone: why, in words.
    case note(String)

    static let onComputer = "This page runs on your computer. Open it there."
    static let viaNetwork = "This page comes over the Taskdesk network, which the page view cannot use yet. Open it on your computer."
    static let unknown = "This page cannot open here. Open it on your computer."

    /// Where `raw` loads from the phone. `base`: the phone listener's address (Pairing.baseURL); `mesh`: the app
    /// reaches the server over the Taskdesk network's proxy.
    static func resolve(_ raw: String, base: URL?, mesh: Bool) -> PreviewLink {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("/preview/") {
            if mesh { return .note(viaNetwork) }
            guard let base, let u = URL(string: s, relativeTo: base)?.absoluteURL else { return .note(unknown) }
            return .web(u)
        }
        guard let u = URL(string: s), let scheme = u.scheme?.lowercased(), scheme == "https" || scheme == "http",
              let host = u.host?.lowercased(), !host.isEmpty else { return .note(unknown) }
        if isLocal(host) { return .note(onComputer) }
        return .web(u)
    }

    /// The person's own computer: loopback names and addresses.
    static func isLocal(_ host: String) -> Bool {
        let h = host.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        return h == "localhost" || h.hasSuffix(".localhost") || h == "::1" || h == "0.0.0.0" || h.hasPrefix("127.")
    }

    /// What a row says: the agent's label, else the page's host and path (web/previews.ts previewName).
    static func name(url: String, label: String) -> String {
        let l = label.trimmingCharacters(in: .whitespacesAndNewlines)
        if !l.isEmpty { return l }
        return detail(url)
    }

    /// The second line of a row: the host (first part) and path, or the file's name for a Taskdesk file preview.
    static func detail(_ url: String) -> String {
        if url.hasPrefix("/preview/") {
            let parts = url.split(separator: "/", omittingEmptySubsequences: true)
            let file = parts.count > 2 ? parts[2...].joined(separator: "/") : ""
            return file.isEmpty ? "Files of this task" : (file.removingPercentEncoding ?? file)
        }
        guard let u = URLComponents(string: url), let host = u.host else { return url }
        let short = host.split(separator: ".").first.map(String.init) ?? host
        return "\(short)\(u.port.map { ":\($0)" } ?? "")\(u.path == "/" ? "" : u.path)"
    }

    /// How long ago, short: now, 5 min, 2 h, 3 d (web/previews.ts previewAgo).
    static func ago(_ at: Double, now: Double) -> String {
        let m = Int(((now - at) / 60_000).rounded())
        if m < 1 { return "now" }
        if m < 60 { return "\(m) min" }
        let h = Int((Double(m) / 60).rounded())
        return h < 24 ? "\(h) h" : "\(Int((Double(h) / 24).rounded())) d"
    }
}

// MARK: - The sheet

/// Full screen: the one page, or the list of the task's pages (newest first) that opens one.
struct PreviewsSheet: View {
    let previews: [TaskPreview]
    let api: API?
    @Environment(\.dismiss) private var dismiss
    @State private var path: [TaskPreview] = []

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if previews.count == 1, let p = previews.first {
                    PreviewPage(preview: p, api: api, close: { dismiss() })
                } else {
                    list
                }
            }
            .navigationDestination(for: TaskPreview.self) { p in PreviewPage(preview: p, api: api, close: { dismiss() }) }
        }
        .onAppear {
            #if DEBUG
            // Screenshots: `-demoPreviewPage <n>` opens the n-th page of the list at once.
            if previews.count > 1, let n = Int(UserDefaults.standard.string(forKey: "demoPreviewPage") ?? ""), previews.indices.contains(n) { path = [previews[n]] }
            #endif
        }
    }

    private var list: some View {
        let now = Date().timeIntervalSince1970 * 1000
        return List(previews, id: \.self) { p in
            NavigationLink(value: p) {
                HStack(spacing: 12) {
                    Image(systemName: icon(p)).font(.body).foregroundStyle(Palette.inkMuted).frame(width: 24)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(PreviewLink.name(url: p.url, label: p.label)).font(.body).foregroundStyle(Palette.ink).lineLimit(2)
                        Text(PreviewLink.detail(p.url)).font(.caption).foregroundStyle(Palette.inkFaint).lineLimit(1).truncationMode(.middle)
                    }
                    Spacer(minLength: 8)
                    Text(PreviewLink.ago(p.at, now: now)).font(.caption).foregroundStyle(Palette.inkFaint).monospacedDigit()
                }
                .padding(.vertical, 2)
            }
        }
        .navigationTitle("Previews")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button { dismiss() } label: { Label("Close", systemImage: "xmark") }.keyboardShortcut(.cancelAction)
            }
        }
    }

    private func icon(_ p: TaskPreview) -> String {
        if case .note = PreviewLink.resolve(p.url, base: api?.pairing.baseURL, mesh: api?.pairing.mesh != nil) { return "laptopcomputer" }
        return p.url.hasPrefix("/preview/") ? "doc.richtext" : "globe"
    }
}

/// One page: the web view with Back, Forward, Reload, the start page, Share and Close; or the note why it cannot load.
struct PreviewPage: View {
    let preview: TaskPreview
    let api: API?
    var close: () -> Void
    @StateObject private var web = PreviewWeb()

    private var link: PreviewLink { PreviewLink.resolve(preview.url, base: api?.pairing.baseURL, mesh: api?.pairing.mesh != nil) }
    private var start: URL? { if case .web(let u) = link { return u }; return nil }
    private var title: String {
        let t = web.title.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? PreviewLink.name(url: preview.url, label: preview.label) : t
    }

    var body: some View {
        Group {
            switch link {
            case .web(let u):
                PreviewWebView(web: web)
                    .overlay { if let e = web.failed { failure(e) } }
                    .overlay(alignment: .top) {
                        if web.loading { ProgressView(value: web.progress).progressViewStyle(.linear).tint(Palette.ink) }
                    }
                    .onAppear { web.open(u) }
            case .note(let why):
                ContentUnavailableView {
                    Label(PreviewLink.name(url: preview.url, label: preview.label), systemImage: "laptopcomputer")
                } description: {
                    Text(why)
                } actions: {
                    Button { UIPasteboard.general.string = preview.url } label: { Label("Copy link", systemImage: "doc.on.doc") }
                }
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button { close() } label: { Label("Close", systemImage: "xmark") }.keyboardShortcut(.cancelAction)
            }
            if start != nil {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        if let u = web.url ?? start {
                            ShareLink(item: u) { Label("Share", systemImage: "square.and.arrow.up") }
                            Button { UIApplication.shared.open(u) } label: { Label("Open in browser", systemImage: "safari") }
                            Button { UIPasteboard.general.url = u } label: { Label("Copy link", systemImage: "doc.on.doc") }
                        }
                    } label: { Label("Share", systemImage: "square.and.arrow.up") }
                }
                ToolbarItemGroup(placement: .bottomBar) {
                    Button { web.view.goBack() } label: { Label("Back", systemImage: "chevron.backward") }
                        .disabled(!web.canGoBack).keyboardShortcut("[", modifiers: .command)
                    Spacer()
                    Button { web.view.goForward() } label: { Label("Forward", systemImage: "chevron.forward") }
                        .disabled(!web.canGoForward).keyboardShortcut("]", modifiers: .command)
                    Spacer()
                    Button { if web.loading { web.view.stopLoading() } else { web.reload() } } label: {
                        Label(web.loading ? "Stop" : "Reload", systemImage: web.loading ? "xmark" : "arrow.clockwise")
                    }
                    .keyboardShortcut("r", modifiers: .command)
                    Spacer()
                    // The page the agent opened, after the person navigated away from it.
                    Button { if let start { web.open(start) } } label: { Label("Start page", systemImage: "house") }
                        .disabled(!web.awayFrom(start))
                        .keyboardShortcut("h", modifiers: [.command, .shift])
                }
            }
        }
    }

    private func failure(_ e: String) -> some View {
        ContentUnavailableView {
            Label("The page did not load", systemImage: "exclamationmark.triangle")
        } description: {
            Text(e)
        } actions: {
            Button("Try again") { web.reload() }
        }
        .background(Palette.bg)
    }
}

/// The web view and what the toolbar shows of it (title, address, back/forward, loading).
@MainActor final class PreviewWeb: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    let view: WKWebView
    @Published var title = ""
    @Published var url: URL?
    @Published var canGoBack = false
    @Published var canGoForward = false
    @Published var loading = false
    @Published var progress = 0.0
    @Published var failed: String?
    private var watches: [NSKeyValueObservation] = []
    private var opened: URL?

    override init() {
        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true
        c.websiteDataStore = .nonPersistent() // nothing of a page stays on the phone
        view = WKWebView(frame: .zero, configuration: c)
        view.allowsBackForwardNavigationGestures = true
        #if DEBUG
        view.isInspectable = true
        #endif
        super.init()
        view.navigationDelegate = self
        view.uiDelegate = self
        watches = [
            view.observe(\.title) { [weak self] v, _ in MainActor.assumeIsolated { self?.title = v.title ?? "" } },
            view.observe(\.url) { [weak self] v, _ in MainActor.assumeIsolated { self?.url = v.url } },
            view.observe(\.canGoBack) { [weak self] v, _ in MainActor.assumeIsolated { self?.canGoBack = v.canGoBack } },
            view.observe(\.canGoForward) { [weak self] v, _ in MainActor.assumeIsolated { self?.canGoForward = v.canGoForward } },
            view.observe(\.isLoading) { [weak self] v, _ in MainActor.assumeIsolated { self?.loading = v.isLoading } },
            view.observe(\.estimatedProgress) { [weak self] v, _ in MainActor.assumeIsolated { self?.progress = v.estimatedProgress } },
        ]
    }

    /// Opens `u` once (the view appears again after a push back), or again when asked (the start page button).
    func open(_ u: URL) {
        if opened != nil, u == opened, view.url != nil, !awayFrom(u) { return }
        opened = u
        failed = nil
        view.load(URLRequest(url: u))
    }

    func reload() {
        failed = nil
        if view.url == nil, let opened { view.load(URLRequest(url: opened)) } else { view.reload() }
    }

    /// The person left the page the agent opened (another page, not only another #anchor).
    func awayFrom(_ start: URL?) -> Bool {
        guard let start, let now = url else { return false }
        func plain(_ u: URL) -> String {
            var c = URLComponents(url: u, resolvingAgainstBaseURL: true)
            c?.fragment = nil
            return c?.string ?? u.absoluteString
        }
        return plain(now) != plain(start)
    }

    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { fail(e) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { fail(e) }
    func webView(_ w: WKWebView, didCommit n: WKNavigation!) { failed = nil }

    private func fail(_ e: Error) {
        let ns = e as NSError
        // A stopped load or a page that replaced itself is no failure.
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        if ns.domain == "WebKitErrorDomain" && ns.code == 102 { return } // frame load interrupted (a download)
        failed = e.localizedDescription
    }

    /// target=_blank and window.open: in this same view (a sandboxed page may open popups).
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if a.targetFrame == nil, let u = a.request.url { w.load(URLRequest(url: u)) }
        return nil
    }
}

private struct PreviewWebView: UIViewRepresentable {
    @ObservedObject var web: PreviewWeb
    func makeUIView(context: Context) -> WKWebView { web.view }
    func updateUIView(_ v: WKWebView, context: Context) {}
}

// MARK: - Elements picked in the preview

/// The block the desktop app's element picker adds to a message (web/picker.ts pickBlock): hidden from the bubble,
/// shown as a short list instead. The same rule as web/picker.ts splitPicks; both run web/picker.cases.json.
enum PickedBlock {
    static let head = "Elements picked in the preview (each one's screenshot is the image named):"
    private static let attached = "Attached files (open them with the Read tool):"

    /// One picked element: its image number (0: none), its first line, where it is written, selector and page.
    struct Shown: Equatable, Decodable {
        var n: Int
        var what: String
        var source: String
        var selector: String
        var url: String
    }

    /// A message's text without its block, and the elements in it.
    static func split(_ text: String) -> (body: String, picks: [Shown]) {
        let at: String.Index
        if let r = text.range(of: "\n\(head)\n") { at = text.index(after: r.lowerBound) }
        else if text.hasPrefix("\(head)\n") { at = text.startIndex }
        else { return (text, []) }
        let rest = String(text[text.index(at, offsetBy: head.count + 1)...])
        let end = rest.range(of: "\n\n\(attached)")
        let block = end.map { String(rest[..<$0.lowerBound]) } ?? rest
        let after = end.map { String(rest[$0.lowerBound...]) } ?? ""
        var picks: [Shown] = []
        for line in block.components(separatedBy: "\n") {
            if let m = line.wholeMatch(of: #/- (?:\[image #(\d+)\]|element): (.*)/#) {
                picks.append(Shown(n: m.1.flatMap { Int($0) } ?? 0, what: String(m.2), source: "", selector: "", url: ""))
                continue
            }
            guard !picks.isEmpty, let kv = line.wholeMatch(of: #/  ([A-Za-z0-9_]+): (.*)/#) else { continue }
            let key = String(kv.1), value = String(kv.2)
            switch key {
            case "selector": picks[picks.count - 1].selector = value
            case "page": picks[picks.count - 1].url = value.components(separatedBy: " · ").last ?? ""
            case "react", "vue", "svelte", "angular":
                picks[picks.count - 1].source = value.firstMatch(of: #/ · (?:written )?at (\S+)/#).map { String($0.1) } ?? ""
            default: break
            }
        }
        var before = String(text[..<at])
        while before.hasSuffix("\n") { before.removeLast() }
        return ((before + after).trimmingCharacters(in: .whitespacesAndNewlines), picks)
    }
}

/// Under the person's text: one row per picked element (its image number, what it is, where it is written), like the
/// web's `PickedList` (web/Chat.tsx).
struct PickedList: View {
    let picks: [PickedBlock.Shown]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(picks.enumerated()), id: \.offset) { _, p in
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: "cursorarrow.rays").font(.caption2).foregroundStyle(Palette.inkFaint)
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(alignment: .firstTextBaseline, spacing: 5) {
                            if p.n > 0 {
                                Text("image #\(p.n)").font(.caption2.weight(.semibold)).foregroundStyle(Palette.inkMuted)
                                    .padding(.horizontal, 5).padding(.vertical, 1)
                                    .background(Palette.surfaceStrong, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
                            }
                            Text(p.what).font(.caption).foregroundStyle(Palette.ink).lineLimit(2).truncationMode(.tail)
                        }
                        if !p.source.isEmpty {
                            Text(p.source).font(.caption2.monospaced()).foregroundStyle(Palette.inkMuted).lineLimit(1).truncationMode(.middle)
                        }
                    }
                }
                .accessibilityElement(children: .combine)
                .contextMenu {
                    if !p.selector.isEmpty { Button { UIPasteboard.general.string = p.selector } label: { Label("Copy selector", systemImage: "doc.on.doc") } }
                    if !p.source.isEmpty { Button { UIPasteboard.general.string = p.source } label: { Label("Copy source", systemImage: "chevron.left.forwardslash.chevron.right") } }
                }
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 7)
        .frame(maxWidth: 320, alignment: .leading)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Palette.line))
    }
}
