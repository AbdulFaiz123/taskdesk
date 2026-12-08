import Foundation

/// The agent's step list (Claude Code's TaskCreate/TaskUpdate, TodoWrite in older CLIs), read from the chat's tool
/// events: the same rules as web/plan.ts, checked by the same cases (web/plan.cases.json, PlanTests). The phone listener
/// sends these tools' input as `args` and their result (server/mobile.ts slimEvents). Pure.
struct PlanItem: Equatable {
    enum Status: String { case pending, in_progress, completed }
    var id: String
    var content: String
    var activeForm: String?
    var status: Status
    /// When the step last moved on (1, 2, 3, …): taken up, then again when done. Orders the shown list.
    var at: Int? = nil
    /// What the step does right now while in progress, else its name.
    var text: String { status == .in_progress && !(activeForm ?? "").isEmpty ? activeForm! : content }
}

/// What the rules read of a chat event.
struct PlanEvent: Decodable {
    var kind: String
    var name: String?
    var args: String?
    var result: String?
    var by: String?
    var hidden: Bool = false
    private enum CodingKeys: String, CodingKey { case kind, name, args, result, by, hidden }
    init(kind: String, name: String?, args: String?, result: String?, by: String? = nil, hidden: Bool = false) {
        self.kind = kind; self.name = name; self.args = args; self.result = result; self.by = by; self.hidden = hidden
    }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        kind = try c.decode(String.self, forKey: .kind)
        name = try c.decodeIfPresent(String.self, forKey: .name)
        args = try c.decodeIfPresent(String.self, forKey: .args)
        result = try c.decodeIfPresent(String.self, forKey: .result)
        by = try? c.decodeIfPresent(String.self, forKey: .by)
        hidden = c.contains(.hidden)
    }
}

enum Plan {
    static let tools: Set<String> = ["TodoWrite", "TaskCreate", "TaskUpdate"]

    private static func status(_ v: Any?) -> PlanItem.Status? { (v as? String).flatMap(PlanItem.Status.init(rawValue:)) }

    /// Applies one tool event to a plan (nil: no plan yet).
    static func apply(_ plan: [PlanItem]?, _ ev: PlanEvent) -> [PlanItem]? {
        guard ev.kind == "tool", let name = ev.name, tools.contains(name), !ev.hidden,
              let data = ev.args?.data(using: .utf8),
              let input = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return plan }
        switch name {
        case "TodoWrite":
            guard let todos = input["todos"] as? [[String: Any]] else { return plan }
            return todos.enumerated().map { i, t in
                PlanItem(id: String(i + 1), content: (t["content"]).map { "\($0)" } ?? "", activeForm: t["activeForm"] as? String,
                         status: status(t["status"]) ?? .pending)
            }
        case "TaskCreate":
            // Claude Code numbers a session's steps 1, 2, 3, … ("Task #3 created"); without the result yet, the next one.
            let last = (plan ?? []).map { Int($0.id) ?? 0 }.max() ?? 0
            let fromResult = ev.result.flatMap { r -> String? in
                guard let m = r.range(of: #"#(\d+)"#, options: .regularExpression) else { return nil }
                return String(r[m].dropFirst())
            }
            let id = fromResult ?? String(max(0, last) + 1)
            // A new list: a new session starts again at #1, and a list that is all done makes room for the next one.
            let fresh = (plan ?? []).isEmpty || id == "1" || plan!.allSatisfy { $0.status == .completed }
            let content = ((input["subject"] as? String) ?? (input["description"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let item = PlanItem(id: id, content: content, activeForm: input["activeForm"] as? String, status: .pending)
            return (fresh ? [] : plan!.filter { $0.id != id }) + [item]
        default: // TaskUpdate
            guard let plan else { return nil }
            let id = input["taskId"].map { "\($0)" } ?? ""
            if input["status"] as? String == "deleted" { return plan.filter { $0.id != id } }
            let st = status(input["status"])
            // A step that moves on (taken up, or done) gets the next number: done steps then line up in the order they
            // were finished, steps in progress in the order they were taken up.
            let next = (plan.compactMap(\.at).max() ?? 0) + 1
            return plan.map { p in
                guard p.id == id else { return p }
                var q = p
                if let st { q.status = st }
                if let st, st != .pending, st != p.status { q.at = next }
                if let s = (input["subject"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty { q.content = s }
                if let a = input["activeForm"] as? String { q.activeForm = a }
                return q
            }
        }
    }

    /// The steps as progress reads: the done ones in the order they were finished, then the ones in progress, then the
    /// open ones in the order the agent made them (web/plan.ts workOrder).
    static func workOrder(_ plan: [PlanItem]) -> [PlanItem] {
        func by(_ st: PlanItem.Status) -> [PlanItem] {
            plan.enumerated().filter { $0.element.status == st }
                .sorted { ($0.element.at ?? .max, $0.offset) < ($1.element.at ?? .max, $1.offset) }.map(\.element)
        }
        return by(.completed) + by(.in_progress) + plan.filter { $0.status == .pending }
    }

    /// Tool calls after a message of the person without any change to the list: the agent went on to other work.
    static let staleAfterMessage = 5
    /// Tool calls without any change to a list that still has open steps: the agent no longer follows it.
    static let staleAfter = 50

    /// The current step list of a chat in work order (nil: none, or none the agent still follows). A done card closes
    /// the list (its open steps count as done); a list with open steps the agent stopped updating is not shown.
    static func of(_ events: [PlanEvent]) -> [PlanItem]? {
        var plan: [PlanItem]? = nil
        var message = false // the person wrote after the last change of the list
        var work = 0 // tool calls since the last change of the list (since that message, when there is one)
        for e in events where !e.hidden {
            if e.kind == "tool", tools.contains(e.name ?? "") {
                plan = apply(plan, e); message = false; work = 0
            } else if e.kind == "done" {
                if let p = plan, p.contains(where: { $0.status != .completed }) {
                    plan = p.map { var q = $0; q.status = .completed; return q }
                }
            } else if e.kind == "user", e.by == "person" {
                if !message { work = 0 }
                message = true
            } else if e.kind == "tool" { work += 1 }
        }
        guard let plan, !plan.isEmpty else { return nil }
        let open = plan.contains { $0.status != .completed }
        if open && work >= (message ? staleAfterMessage : staleAfter) { return nil }
        return workOrder(plan)
    }

    static func of(_ events: [ChatEvent]) -> [PlanItem]? {
        of(events.map { PlanEvent(kind: $0.kind, name: $0.name, args: $0.args, result: $0.result, by: $0.by) })
    }

    /// Steps show only when they help: two or more.
    static func shows(_ plan: [PlanItem]?) -> Bool { (plan?.count ?? 0) >= 2 }

    /// The step in progress (the newest one started, else the first open one) and the counts, for one line.
    static func head(_ plan: [PlanItem]) -> (done: Int, of: Int, index: Int) {
        let done = plan.filter { $0.status == .completed }.count
        let index = plan.lastIndex { $0.status == .in_progress } ?? plan.firstIndex { $0.status != .completed } ?? -1
        return (done, plan.count, index)
    }
}
