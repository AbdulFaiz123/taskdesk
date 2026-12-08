import SwiftUI

/// A task row's status line under the title: which colour (`Kind`) and which word (`Word`). The rule of
/// web/rowstatus.ts, written again here; every case of web/rowstatus.cases.json runs in RowStatusTests (and on the
/// web and Android). Change them together.
enum RowStatus {
    enum Kind: String { case work, need, bad, limit, done, later, flow, idle }
    enum Word: String { case room, now, passkey, back, later, nextRun, workflow, loginExpired, limit, error, done, yourTurn, none = "" }

    /// What the rule reads of a task, plus its list ("input", "working", "reminders", "workflows", "archived").
    struct Input {
        var busy: Bool
        var status: String
        var pending: String?
        var approval = false
        var placeWait = false
        var limitLogin = false
        var remindAt = false
        var view: String
        var needsYou: Bool
        var hasRun = false
    }

    static func kind(_ t: Input) -> Kind {
        if t.busy { return .work }
        if t.view == "reminders" { return .later }
        if t.view == "workflows" && !t.needsYou { return .flow }
        if t.status == "input" && t.pending == "error" { return .bad }
        if t.status == "input" && t.pending == "limit" { return .limit }
        if t.status == "input" && t.pending == "done" { return .done }
        if t.needsYou { return .need }
        if t.view == "input" && t.pending == "reply" && !t.placeWait { return .need }
        return .idle
    }

    static func word(_ t: Input) -> Word {
        if t.placeWait { return .room }
        switch kind(t) {
        case .work: return .now
        case _ where t.approval: return .passkey
        case .later: return t.remindAt ? .back : .later
        case .flow: return t.hasRun ? .nextRun : .workflow
        case .limit: return t.limitLogin ? .loginExpired : .limit
        case .bad: return .error
        case .done: return .done
        case .need: return .yourTurn
        case .idle: return .none
        }
    }

    /// The round mark at the start of a row (web/rowstatus.ts `rowMark`): the state at a glance.
    enum Mark: String { case working, question, passkey, error, limit, done, later, workflow, archived, idle }

    static func mark(_ t: Input) -> Mark {
        let k = kind(t)
        if k == .work { return .working }
        if t.approval { return .passkey }
        switch k {
        case .need: return .question
        case .bad: return .error
        case .limit: return .limit
        case .done: return .done
        case .later: return .later
        case .flow: return .workflow
        default: return t.view == "archived" || t.status == "archived" ? .archived : .idle
        }
    }

    static func color(_ k: Kind) -> Color {
        switch k {
        case .work: return Palette.live
        case .need: return Palette.turn
        case .bad: return Palette.danger
        case .limit: return Palette.priority
        case .done, .later, .flow, .idle: return Palette.inkFaint
        }
    }
}

extension TaskItem {
    /// The list as the row rule names it.
    var rowView: String {
        switch view {
        case .working: return "working"
        case .reminders: return "reminders"
        case .workflows: return "workflows"
        case .archived: return "archived"
        default: return "input"
        }
    }

    /// The next run of its workflow, if it knows one.
    var nextRunAt: Double? { workflow?.jobs.compactMap { $0.paused == nil ? $0.nextRunAt : nil }.min() }

    var rowInput: RowStatus.Input {
        RowStatus.Input(
            busy: busy, status: status, pending: pending, approval: approval != nil, placeWait: placeWait != nil,
            limitLogin: limitLogin == true, remindAt: remindAt != nil, view: rowView, needsYou: needsYou, hasRun: nextRunAt != nil)
    }

    /// The row's title: a Bot's row always carries the Bot's name.
    var rowTitle: String {
        if let name = bot?.name?.trimmingCharacters(in: .whitespaces), !name.isEmpty { return name }
        return IssueKey.split(title).title
    }

    /// The status line's text.
    var rowText: String {
        switch RowStatus.word(rowInput) {
        case .room: return "Waiting for room"
        case .now: return now?.text ?? "Working"
        case .passkey: return "Passkey"
        case .back: return remindAt.map { "Back \(RemindTime.text($0))" } ?? "Later"
        case .later: return "Later"
        case .nextRun: return nextRunAt.map { "Next run \(RemindTime.text($0))" } ?? "Workflow"
        case .workflow: return "Workflow"
        case .loginExpired: return "Login expired"
        case .limit: return "Limit"
        case .error: return "Error"
        case .done: return "Done"
        case .yourTurn: return "Your turn"
        case .none: return ""
        }
    }
}
