import SwiftUI

/// A Bot's page on the phone (docs/bots.md; the web's Bot settings): its state, its work list (read only: what it does
/// now, what waits, Done folded), its routines (what each checks, the last run; pause, resume, run now),
/// its name, face, job, budget and level, and End Bot. Opens from the stat tiles over a Bot's chat. Every change is a
/// task action (`bot`, `rename`, `pause-job`, `resume-job`, `run-job`), the same calls as the web.
struct BotSheet: View {
    let taskId: String
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var face = ""
    @State private var pickFace = false
    @State private var name = ""
    @State private var job = ""
    @State private var budget = ""
    @State private var level = 1
    @State private var loaded = false
    @State private var busy: String?
    @State private var confirmEnd = false

    private var b: BotStats? { store.bot(taskId) }
    private var task: TaskItem? { store.task(taskId) }
    private var jobs: [TaskItem.Workflow.Job] { task?.workflow?.jobs ?? [] }
    private var budgetValue: Double? { budget.trimmingCharacters(in: .whitespaces).isEmpty ? 0 : Double(budget.replacingOccurrences(of: ",", with: ".")) }
    private var changed: Bool {
        guard let b else { return false }
        return face != b.bot.face || name.trimmingCharacters(in: .whitespaces) != b.bot.name || job.trimmingCharacters(in: .whitespacesAndNewlines) != b.bot.job || budgetValue != b.bot.budget || level != b.bot.level
    }
    private var valid: Bool { !name.trimmingCharacters(in: .whitespaces).isEmpty && !job.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && budgetValue != nil }

    var body: some View {
        NavigationStack {
            Form {
                if let b {
                    Section {
                        LabeledContent("State", value: b.stateText)
                        if let m = b.bot.metric?.text { LabeledContent("Outcome", value: m) }
                        LabeledContent("Spend", value: b.spendText)
                        if let c = b.aiCost { LabeledContent("Claude use this week", value: BotStats.money(c)) }
                    }
                    Section {
                        let w = task?.workSorted ?? []
                        let open = w.filter { $0.status != "done" }, done = w.filter { $0.status == "done" }
                        if open.isEmpty { Text("Nothing in progress or waiting.").foregroundStyle(Palette.inkMuted) }
                        ForEach(open) { workRow($0) }
                        if !done.isEmpty {
                            DisclosureGroup("Done (\(done.count))") { ForEach(done) { workRow($0) } }.foregroundStyle(Palette.inkMuted)
                        }
                    } header: { Text("Work") } footer: { HelpText("The Bot keeps this list itself. Ask it in the chat to add or change work.") }
                    Section {
                        if jobs.isEmpty { Text("No routine: it wakes up only when you write to it.").foregroundStyle(Palette.inkMuted) }
                        ForEach(Array(jobs.enumerated()), id: \.offset) { _, j in routine(j) }
                    } header: { Text("Routines") } footer: { HelpText("Run now starts a wake-up at once. A paused routine does not run and costs nothing.") }
                    Section("Bot") {
                        HStack {
                            Button { pickFace = true } label: { BotFaceView(face: face.isEmpty ? "g:ghost" : face, size: 22) }
                                .buttonStyle(.plain).accessibilityLabel("Change the icon")
                                .popover(isPresented: $pickFace) { BotFacePicker(face: $face).padding(18).frame(minWidth: 320).presentationCompactAdaptation(.popover) }
                            Divider()
                            TextField("Name", text: $name).textInputAutocapitalization(.words)
                        }
                        TextField("What it owns, in one or two sentences", text: $job, axis: .vertical).lineLimit(2 ... 6)
                    }
                    Section {
                        HStack {
                            Text("Budget")
                            Spacer()
                            Text("$").foregroundStyle(Palette.inkMuted)
                            TextField("0", text: $budget).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(width: 90)
                            Text("a month").foregroundStyle(Palette.inkMuted)
                        }
                        Picker("Level", selection: $level) {
                            ForEach(BotStats.levels.indices, id: \.self) { i in Text("\(i) · \(BotStats.levels[i])").tag(i) }
                        }
                    } footer: {
                        HelpText("Budget: company spend it may decide on (domains, tools), not Claude use; 0 = every payment is a card first. Level: what it may do without asking; everything above it becomes a card.")
                    }
                    Section {
                        Button("End Bot…", role: .destructive) { confirmEnd = true }.disabled(busy != nil)
                    } footer: { HelpText("The task and its routines stay; it is a normal task again.") }
                } else {
                    Text("This is no longer a Bot.").foregroundStyle(Palette.inkMuted)
                }
            }
            .navigationTitle(b.map { BotGlyph.title($0.bot.face, $0.bot.name) } ?? "Bot")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if busy == "save" { ProgressView() } else { Button("Save") { Task { await save() } }.disabled(!changed || !valid || busy != nil) }
                }
            }
            .confirmationDialog("End the Bot? The task and its routines stay.", isPresented: $confirmEnd, titleVisibility: .visible) {
                Button("End Bot", role: .destructive) { Task { await end() } }
            }
            .onAppear(perform: fill)
        }
    }

    private func routine(_ j: TaskItem.Workflow.Job) -> some View {
        let id = j.id ?? ""
        let paused = j.paused != nil
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(CronText.words(j.cron)).font(.body.weight(.medium))
                Spacer()
                Text(paused ? "Paused" : j.nextRunAt.map { "Next \(BotStats.when($0))" } ?? "").font(.caption).foregroundStyle(paused ? Palette.danger : Palette.inkMuted)
            }
            if let n = j.title, !n.isEmpty { Text(n).font(.caption).foregroundStyle(Palette.inkMuted).lineLimit(1) } else if let p = j.prompt, !p.isEmpty { Text(p).font(.caption).foregroundStyle(Palette.inkMuted).lineLimit(2) }
            if let a = j.about, !a.isEmpty { Text(a).font(.caption).foregroundStyle(Palette.ink) }
            if let l = j.last {
                Label(l.text.isEmpty ? (l.end == "quiet" ? "Nothing new" : l.end == "failed" ? "Failed" : "Reported") : l.text, systemImage: "circle.fill")
                    .labelStyle(LastRunStyle(color: l.end == "failed" ? Palette.danger : l.end == "quiet" ? Palette.live : Palette.info, when: BotStats.when(l.at)))
                    .font(.caption).foregroundStyle(l.end == "failed" ? Palette.danger : Palette.inkMuted).lineLimit(2)
            }
            HStack(spacing: 10) {
                Button { Task { await act("run-job", id) } } label: { Label("Run now", systemImage: "play.fill") }
                    .disabled(b?.working == true || busy != nil)
                Button { Task { await act(paused ? "resume-job" : "pause-job", id) } } label: { Label(paused ? "Resume" : "Pause", systemImage: paused ? "arrow.clockwise" : "pause.fill") }
                    .disabled(busy != nil)
                if busy == id { ProgressView() }
            }
            .buttonStyle(.bordered).controlSize(.small).disabled(id.isEmpty)
        }
        .padding(.vertical, 2)
    }

    /// One item of the work list: a status dot, the title (a link when it has one), its note and who asked.
    private func workRow(_ w: TaskItem.WorkItem) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: w.status == "done" ? "checkmark.circle.fill" : w.status == "doing" ? "circle.lefthalf.filled" : "circle")
                .foregroundStyle(w.status == "done" ? Palette.live : w.status == "doing" ? Palette.info : Palette.inkMuted)
                .accessibilityLabel(w.status == "done" ? "Done" : w.status == "doing" ? "In progress" : "Backlog")
            VStack(alignment: .leading, spacing: 2) {
                if let u = w.url.flatMap(URL.init(string:)) { Link(w.title, destination: u).foregroundStyle(Palette.ink) } else { Text(w.title) }
                if let n = w.note, !n.isEmpty { Text(n).font(.caption).foregroundStyle(Palette.inkMuted) }
                if let f = w.from, !f.isEmpty { Text("from \(f)").font(.caption2).foregroundStyle(Palette.inkMuted) }
            }
        }
        .padding(.vertical, 1)
    }

    private func fill() {
        guard !loaded, let b else { return }
        loaded = true
        face = b.bot.face
        name = b.bot.name
        job = b.bot.job
        budget = b.bot.budget == 0 ? "" : BotStats.money(b.bot.budget).replacingOccurrences(of: "$", with: "")
        level = b.bot.level
    }

    private func act(_ action: String, _ jobId: String) async {
        busy = jobId
        defer { busy = nil }
        await store.run(taskId, action, body: ["jobId": jobId])
    }

    private func save() async {
        guard let b, let budgetValue else { return }
        busy = "save"
        defer { busy = nil }
        let f = face.trimmingCharacters(in: .whitespaces), n = name.trimmingCharacters(in: .whitespaces)
        guard await store.run(taskId, "bot", body: ["face": f, "name": n, "job": job.trimmingCharacters(in: .whitespacesAndNewlines), "budget": budgetValue, "level": level]) else { return }
        // The title follows the name while it is still the Bot's own ("🤖 Name"), like when the Bot was made.
        if let t = task, t.title == BotGlyph.title(b.bot.face, b.bot.name), BotGlyph.title(f, n) != t.title { await store.run(taskId, "rename", body: ["title": BotGlyph.title(f, n)]) }
        dismiss()
    }

    private func end() async {
        busy = "end"
        defer { busy = nil }
        if await store.run(taskId, "bot", body: ["off": true]) { dismiss() }
    }
}

/// The last run of a routine: a colored dot, its words, and when.
private struct LastRunStyle: LabelStyle {
    let color: Color
    let when: String
    func makeBody(configuration: Configuration) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            configuration.icon.font(.system(size: 6)).foregroundStyle(color)
            configuration.title
            Text("· \(when)").foregroundStyle(Palette.inkMuted)
        }
    }
}

/// A cron line in a few words ("Every day 07:00", "Every 30 min"); anything unusual shows as it is.
enum CronText {
    static func words(_ cron: String) -> String {
        let p = cron.split(separator: " ").map(String.init)
        guard p.count == 5 else { return cron }
        let (m, h, dom, mon, dow) = (p[0], p[1], p[2], p[3], p[4])
        guard dom == "*", mon == "*" else { return cron }
        if h == "*", let n = m.split(separator: "/").last.flatMap({ Int($0) }), m.hasPrefix("*/") { return "Every \(n) min" }
        if h == "*", let mm = Int(m) { return "Every hour at :\(String(format: "%02d", mm))" }
        if m.allSatisfy(\.isNumber), let mm = Int(m) {
            if h.hasPrefix("*/"), let n = Int(h.dropFirst(2)) { return "Every \(n) h at :\(String(format: "%02d", mm))" }
            let hours = h.split(separator: ",").compactMap { Int($0) }
            guard !hours.isEmpty, hours.count == h.split(separator: ",").count else { return cron }
            let times = hours.map { String(format: "%02d:%02d", $0, mm) }.joined(separator: ", ")
            switch dow {
            case "*": return "Every day \(times)"
            case "1-5": return "Weekdays \(times)"
            default:
                let names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
                let days = dow.split(separator: ",").compactMap { Int($0) }
                guard !days.isEmpty, days.allSatisfy({ (0 ... 7).contains($0) }) else { return cron }
                return "\(days.map { names[$0] }.joined(separator: ", ")) \(times)"
            }
        }
        return cron
    }
}
