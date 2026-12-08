import Foundation

/// GET /api/care (server/routes/care.ts `careStatus`): Settings › Care's one status. The web's `CareStatus` (web/care.ts).
struct CareStatus: Decodable, Equatable {
    struct Settings: Decodable, Equatable { var repair: Bool; var reports: String }
    struct Nightly: Decodable, Equatable {
        var available: Bool
        var on: Bool
        var taskId: String?
        var cron: String?
        var nextRunAt: Double?
        var lastRunAt: Double?
        var last: String?
        var why: String?
        var summary: String?
        var summaryAt: Double?
    }
    struct Update: Decodable, Equatable {
        var mode: String
        var installed: Bool?
        var auto: Bool?
        var state: String?
        var channel: String?
        var message: String?
        var version: VersionInfo?
    }
    struct Summary: Decodable, Equatable { var total: Int; var open: Int; var fixed: Int; var repairs: Int; var reported: Int; var taskdesk: Int }
    var settings: Settings
    var nightly: Nightly
    var update: Update
    var summary: Summary
    var failures: [CareFailure]
    var repo: String
    var github: String?
    var sending: Bool
}

/// One entry of the failure log (server/care.ts `Failure`).
struct CareFailure: Decodable, Equatable, Identifiable {
    struct Repair: Decodable, Equatable { var state: String; var at: Double; var why: String? }
    struct Report: Decodable, Equatable { var at: Double; var via: String; var url: String?; var status: String? }
    var id: String
    var at: Double
    var last: Double
    var count: Int
    var kind: String
    var task: String
    var title: String
    var job: String?
    var cron: String?
    var text: String
    var repair: Repair?
    var cause: String?
    var note: String?
    var fixedAt: Double?
    var report: Report?
}

/// Settings › Care's words: web/care.ts, the same cases (web/care.cases.json) run by CareTests here, web/care.test.ts
/// and Android's CareTest. Change them together.
enum CareRules {
    /// tone: ok | now | warn | muted.
    struct Label: Equatable, Decodable { var text: String; var tone: String }
    struct Line: Equatable, Decodable { var text: String; var warn: Bool }

    static let reports: [(id: String, label: String, tip: String)] = [
        ("issue", "Issue", "A GitHub issue for each problem in Taskdesk itself, masked, after a search for the same one (default)"),
        ("issue+pr", "Issue and fix", "Also a pull request with the fix and a test from a fork or a worktree; never merged by itself"),
        ("off", "Off", "Nothing leaves by itself; Report a bug still works"),
    ]

    static func kindLabel(_ k: String) -> String {
        switch k {
        case "run-failed": return "Run failed"
        case "gate-error": return "Gate failed"
        case "gate-timeout": return "Gate too slow"
        case "paused": return "Job paused"
        case "stuck": return "Bot stuck"
        case "turn-error": return "Error"
        default: return k
        }
    }

    /// The one-word state of a failure: fixed, repairing, reported, open.
    static func failureState(_ f: CareFailure) -> Label {
        if let at = f.fixedAt, at != 0 { return Label(text: f.report != nil ? "Fixed · reported" : "Fixed", tone: "ok") }
        if f.repair?.state == "started" { return Label(text: "Repairing", tone: "now") }
        if f.repair?.state == "queued" { return Label(text: "Repair waits", tone: "now") }
        if f.report != nil { return Label(text: "Reported", tone: "muted") }
        return Label(text: "Open", tone: "warn")
    }

    /// The update line: up to date, behind, failed or off (a server or a single computer).
    static func updateLine(_ u: CareStatus.Update) -> Line {
        let server = u.mode == "server"
        if server && u.installed == false { return Line(text: "Not set up on this server (one root command, see General)", warn: true) }
        if u.state == "failed" { return Line(text: "The last update failed" + ((u.message ?? "").isEmpty ? "" : ": \(u.message!)"), warn: true) }
        if server && u.auto == false { return Line(text: "Automatic updates are off", warn: true) }
        if let b = u.version?.behind, b.commits > 0 {
            return Line(text: "\(b.commits) change\(b.commits == 1 ? "" : "s") behind" + (server ? "" : "; this computer updates within 5 minutes"), warn: b.stale == true)
        }
        if server, let c = u.channel, !c.isEmpty { return Line(text: "Up to date · automatic · \(ServerInfo.channelName(c).lowercased())", warn: false) }
        return Line(text: "Up to date · automatic", warn: false)
    }

    /// What the last nightly care run did, in one line. `now` in milliseconds.
    static func nightlyLine(_ n: CareStatus.Nightly, now: Double = Date().timeIntervalSince1970 * 1000) -> String {
        if !n.available { return n.why ?? "Not on this install" }
        if !n.on { return "Off" }
        func when(_ t: Double) -> String {
            let h = Int(((now - t) / 3_600_000).rounded())
            return h < 1 ? "less than an hour ago" : h < 48 ? "\(h) h ago" : "\(Int((Double(h) / 24).rounded())) days ago"
        }
        if let s = n.summary, !s.isEmpty, let at = n.summaryAt, at != 0 { return "\(when(at)): \(s)" }
        if let at = n.lastRunAt, at != 0 { return when(at) + ((n.last ?? "").isEmpty ? "" : ": \(n.last!)") }
        return "Not run yet; every night at 03:30"
    }
}
