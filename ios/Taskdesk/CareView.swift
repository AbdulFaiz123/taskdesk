import SwiftUI

/// Settings › Care (docs/care.md), the web's Care section on the phone: how Taskdesk keeps itself healthy. Updates (the
/// Server page has Update now), repairs at once, the nightly care run, reports of problems in Taskdesk itself, bug
/// reports and the failures of the last 7 days (a tap opens the task). Android's CarePage (ui/CarePage.kt) is the same
/// page; the words come from CareRules (web/care.ts).
struct CareView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var care: CareStatus?
    @State private var failed: String?
    @State private var busy = false
    @State private var note: (ok: Bool, text: String)?

    var body: some View {
        Form {
            if let note {
                Section { Label(note.text, systemImage: note.ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill").foregroundStyle(note.ok ? Color.green : Color.red).font(.subheadline) }
            }
            if let care { healthy(care) } else {
                Section { if let failed { Text(failed).foregroundStyle(.secondary) } else { ProgressView() } }
            }
            BugReportsSection()
            if let care { failures(care) }
        }
        .navigationTitle("Care")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    @ViewBuilder private func healthy(_ c: CareStatus) -> some View {
        Section {
            let up = CareRules.updateLine(c.update)
            if c.update.mode == "server" {
                NavigationLink { ServerView() } label: { updates(up) }
            } else {
                updates(up)
            }
            Toggle("Repair failures at once", isOn: Binding(get: { c.settings.repair }, set: { on in
                change(["repair": on], on ? "Failures get repaired at once." : "No repairs at once; the nightly care run still looks at them.")
            }))
            .tint(Palette.live)
            .disabled(busy || store.offline)
            Toggle("Nightly care", isOn: Binding(get: { c.nightly.on }, set: { on in
                change(["nightly": on], on ? "Nightly care is on." : "Nightly care is off.")
            }))
            .tint(Palette.live)
            .disabled(busy || store.offline || !c.nightly.available)
            Picker("Report problems in Taskdesk", selection: Binding(get: { c.settings.reports }, set: { r in
                change(["reports": r], r == "off" ? "No reports leave by themselves." : r == "issue" ? "Problems in Taskdesk go upstream as issues." : "Problems in Taskdesk go upstream as issues with a fix.")
            })) {
                ForEach(CareRules.reports, id: \.id) { r in Text(r.label).tag(r.id) }
            }
            .disabled(busy || store.offline)
            nightly(c.nightly)
        } header: { Text("Keeps itself healthy") } footer: {
            Text("A scheduled job that fails gets repaired in its task right away (once a day per job); it asks you only when only you can fix it. Nightly care runs at 03:30: updates, the day's failures, upstream reports and the retro. "
                + "Problems whose cause is in Taskdesk itself go to \(c.repo) on GitHub\(c.github.map { " as \($0)" } ?? "")\(c.sending ? ", else privately to the Taskdesk team" : ""), masked. "
                + (CareRules.reports.first { $0.id == c.settings.reports }?.tip ?? ""))
        }
    }

    private func updates(_ up: CareRules.Line) -> some View {
        LabeledContent("Updates") {
            Text(up.text).foregroundStyle(up.warn ? Color.orange : .secondary).multilineTextAlignment(.trailing)
        }
    }

    @ViewBuilder private func nightly(_ n: CareStatus.Nightly) -> some View {
        let line = CareRules.nightlyLine(n)
        let row = VStack(alignment: .leading, spacing: 2) {
            Text("Last nightly run")
            Text(line).font(.footnote).foregroundStyle(.secondary)
        }
        if let id = n.taskId {
            Button { open(id) } label: {
                HStack {
                    row
                    Spacer()
                    Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
                }
            }
            .foregroundStyle(Palette.ink)
        } else {
            row
        }
    }

    @ViewBuilder private func failures(_ c: CareStatus) -> some View {
        Section {
            if c.failures.isEmpty { Text("None").foregroundStyle(.secondary) }
            ForEach(c.failures.prefix(20)) { f in
                let st = CareRules.failureState(f)
                Button { open(f.task) } label: {
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(CareRules.kindLabel(f.kind)) · \(f.title)\(f.count > 1 ? " · \(f.count)×" : "")").lineLimit(2)
                            Text(f.note.map { "Found: \($0)" } ?? f.text).font(.footnote).foregroundStyle(.secondary).lineLimit(3)
                            Text(Date(timeIntervalSince1970: f.last / 1000), format: .dateTime.day().month().hour().minute()).font(.caption).foregroundStyle(.tertiary)
                        }
                        Spacer()
                        Text(st.text).font(.caption.weight(.semibold)).foregroundStyle(tone(st.tone))
                    }
                }
                .foregroundStyle(Palette.ink)
                .contextMenu {
                    Button { open(f.task) } label: { Label("Open the task", systemImage: "arrow.up.right") }
                    if let s = f.report?.url, let u = URL(string: s) {
                        Link(destination: u) { Label("Open the report", systemImage: "ladybug") }
                    }
                }
            }
        } header: {
            Text("Failures, last 7 days" + (c.summary.total > 0 ? " · \(c.summary.open) open, \(c.summary.fixed) fixed" : ""))
        } footer: {
            Text("Failed scheduled runs, gates that failed or were too slow, jobs Taskdesk paused, stuck Bots and errors. Tap one to open its task.")
        }
    }

    private func tone(_ t: String) -> Color {
        switch t {
        case "ok": return .green
        case "now": return Palette.live
        case "warn": return .orange
        default: return .secondary
        }
    }

    private func open(_ id: String) {
        dismiss()
        Push.shared.openTask = id
    }

    private func load() async {
        guard let api = store.api, store.pairing?.isDemo != true else { return }
        do {
            care = try await api.care()
            failed = nil
        } catch {
            if care == nil { failed = error.localizedDescription }
        }
    }

    private func change(_ body: [String: Any], _ done: String) {
        guard let api = store.api else { return }
        Task {
            busy = true
            defer { busy = false }
            do {
                care = try await api.setCare(body)
                note = (true, done)
            } catch {
                note = (false, error.localizedDescription)
            }
        }
    }
}
