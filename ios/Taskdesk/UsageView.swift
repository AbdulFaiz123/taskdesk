import SwiftUI

/// One Claude account with its usage (GET /api/accounts). A shared server sends all fields; a single-user Mac only
/// the email, plan and usage, so everything else is optional.
struct AccountUsage: Codable, Identifiable {
    var accountId: String?
    var email: String
    var name: String?
    var plan: String?
    var active: Bool?
    var expired: Bool?
    var usage: UsageInfo?
    var limitedUntil: Double?
    /// ok | limited | problem | rejected | no-token
    var state: String?
    var checkedAt: Double?
    var problem: String?
    var mayUse: Bool?
    var hasToken: Bool?
    var rank: Int?
    var tasks: [TaskRef]?

    /// `noFiveHour`: the account has only a weekly limit (e.g. Claude Ultra), so there is no 5-hour bar.
    struct UsageInfo: Codable { var fiveHour: Window?; var sevenDay: Window?; var at: Double?; var noFiveHour: Bool? }
    struct Window: Codable { var pct: Double; var resetsAt: Double? }
    struct TaskRef: Codable { var id: String; var title: String }

    enum CodingKeys: String, CodingKey {
        case accountId = "id", email, name, plan, active, expired, usage, limitedUntil, state, checkedAt, problem, mayUse, hasToken, rank, tasks
    }

    var id: String { accountId ?? email }
    var title: String { name ?? email }
    /// The state as a shared server says it; a single-user Mac (no `state`): from the other fields.
    var effectiveState: String {
        if let state { return state }
        if expired == true { return "rejected" }
        if let l = limitedUntil, l > Date().timeIntervalSince1970 * 1000 { return "limited" }
        return "ok"
    }
    /// When the numbers were last checked; a single-user Mac (no `checkedAt`): when the usage was read.
    var checked: Date? { (checkedAt ?? usage?.at).map { Date(timeIntervalSince1970: $0 / 1000) } }
}

/// Every Claude account the person's tasks may use: where it stands at its 5-hour and weekly limits (only the weekly
/// one for a plan without a 5-hour limit), when they reset, whether tasks can use it now, and how many tasks run on it.
struct UsageView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var accounts: [AccountUsage]?
    @State private var error: String?

    private var shown: [AccountUsage] {
        (accounts ?? []).filter { $0.mayUse ?? true }.sorted { ($0.rank ?? Int.max) < ($1.rank ?? Int.max) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 12) {
                    if let error {
                        Label(error, systemImage: "wifi.exclamationmark").font(.footnote).foregroundStyle(Palette.danger)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if accounts == nil && error == nil {
                        ProgressView().padding(.top, 40)
                    } else if accounts != nil && shown.isEmpty {
                        Text("No Claude account yet.").font(.subheadline).foregroundStyle(Palette.inkFaint).padding(.top, 40)
                    }
                    ForEach(shown) { a in UsageCard(account: a) }
                    if !shown.isEmpty {
                        Text("Your tasks use the first account in your order that has room. Pull down to check every account now.")
                            .font(.caption).foregroundStyle(Palette.inkFaint)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.top, 4)
                    }
                }
                .padding(16)
            }
            .background(Palette.bg)
            .refreshable { await load(refresh: true) }
            .task { await load(refresh: false) }
            .navigationTitle("Claude usage")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    private func load(refresh: Bool) async {
        guard let api = store.api else { return }
        do {
            let list = try await api.accounts(refresh: refresh)
            withAnimation(.snappy) { accounts = list; error = nil }
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct UsageCard: View {
    let account: AccountUsage
    /// The account switch (a task's limit row): "Use this account" and, for a rejected login, "Sign in again".
    var onUse: (() -> Void)? = nil
    var onRelogin: (() -> Void)? = nil
    var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(account.title).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink).lineLimit(1).truncationMode(.middle)
                    if let p = account.plan, !p.isEmpty { Text(p).font(.caption).foregroundStyle(Palette.inkFaint) }
                }
                Spacer(minLength: 4)
                StateBadge(account: account)
            }
            if let problem = account.problem, account.effectiveState == "problem" || account.effectiveState == "rejected" {
                Text(problem).font(.footnote).foregroundStyle(Palette.danger).fixedSize(horizontal: false, vertical: true)
            } else if account.effectiveState == "rejected" {
                Text("Claude rejected its token. Sign it in again on the Mac.").font(.footnote).foregroundStyle(Palette.danger)
            }
            if let until = account.limitedUntil, account.effectiveState == "limited" {
                Text("Usable again \(resetText(until))").font(.footnote).foregroundStyle(Palette.inkMuted)
            }
            VStack(spacing: 10) {
                if account.usage?.noFiveHour == true {
                    UsageBar(label: "Week", window: account.usage?.sevenDay)
                    Text("Claude reports no 5-hour limit").font(.caption).foregroundStyle(Palette.inkFaint)
                        .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    UsageBar(label: "5 hours", window: account.usage?.fiveHour)
                    UsageBar(label: "Week", window: account.usage?.sevenDay)
                }
            }
            HStack(spacing: 6) {
                let n = account.tasks?.count ?? 0
                if n > 0 {
                    Circle().fill(Palette.live).frame(width: 6, height: 6)
                    Text("\(n) \(n == 1 ? "task" : "tasks") running").foregroundStyle(Palette.inkMuted)
                } else {
                    Text("No task running").foregroundStyle(Palette.inkFaint)
                }
                Spacer()
                if let d = account.checked {
                    Text("checked \(d, format: .relative(presentation: .named))").foregroundStyle(Palette.inkFaint)
                } else {
                    Text("not checked yet").foregroundStyle(Palette.inkFaint)
                }
            }
            .font(.caption)
            if onUse != nil || onRelogin != nil {
                HStack(spacing: 10) {
                    if let onRelogin {
                        Button(action: onRelogin) { CardButtonLabel(text: "Sign in again", primary: onUse == nil) }
                            .buttonStyle(PressStyle()).disabled(busy)
                    }
                    if let onUse {
                        Button(action: onUse) { CardButtonLabel(text: busy ? "Switching…" : "Use this account", primary: true) }
                            .buttonStyle(PressStyle()).disabled(busy)
                    }
                    Spacer(minLength: 0)
                }
            }
        }
        .padding(14)
        .raisedCard()
        .accessibilityElement(children: onUse == nil && onRelogin == nil ? .combine : .contain)
    }
}

private struct CardButtonLabel: View {
    let text: String
    let primary: Bool
    var body: some View {
        Text(text).font(.subheadline.weight(.semibold))
            .padding(.horizontal, 14).frame(height: 34)
            .background(primary ? Palette.ink : Color.clear, in: Capsule())
            .overlay(Capsule().strokeBorder(primary ? Color.clear : Palette.line, lineWidth: 1))
            .foregroundStyle(primary ? Palette.onInk : Palette.ink)
    }
}

/// A task's limit row (pending "limit"): the accounts the person may use, to put one first ("Use this account"; the
/// tasks that wait on a limit go on), and for a login Claude rejected "Sign in again" (Taskdesk's automatic re-login).
struct AccountSwitchView: View {
    /// The task waits for an expired login (else for a usage limit): the lede says so.
    let login: Bool
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var accounts: [AccountUsage]?
    @State private var error: String?
    @State private var note: String?
    @State private var busy: String?

    private var shown: [AccountUsage] {
        (accounts ?? []).filter { $0.mayUse ?? true }.sorted { ($0.rank ?? Int.max) < ($1.rank ?? Int.max) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 12) {
                    Text(login
                         ? "The Claude login expired. Sign it in again or use another account, then reply to go on."
                         : "The Claude account hit its usage limit. Use another account and the task goes on.")
                        .font(.footnote).foregroundStyle(Palette.inkMuted)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4)
                    if let note {
                        Label(note, systemImage: "checkmark.circle").font(.footnote).foregroundStyle(Palette.inkMuted)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4)
                    }
                    if let error {
                        Label(error, systemImage: "exclamationmark.triangle").font(.footnote).foregroundStyle(Palette.danger)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4)
                    }
                    if accounts == nil && error == nil {
                        ProgressView().padding(.top, 40)
                    } else if accounts != nil && shown.isEmpty {
                        Text("No Claude account yet.").font(.subheadline).foregroundStyle(Palette.inkFaint).padding(.top, 40)
                    }
                    ForEach(shown) { a in
                        UsageCard(account: a,
                                  onUse: a.active == true || a.effectiveState == "rejected" || a.effectiveState == "no-token" ? nil : { use(a) },
                                  onRelogin: a.accountId != nil && (a.effectiveState == "rejected" || a.effectiveState == "no-token") ? { relogin(a) } : nil,
                                  busy: busy != nil)
                    }
                }
                .padding(16)
            }
            .background(Palette.bg)
            .refreshable { await load(refresh: true) }
            .task { await load(refresh: false) }
            .navigationTitle(login ? "Sign in again" : "Switch account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    private func load(refresh: Bool) async {
        guard let api = store.api else { return }
        do {
            let list = try await api.accounts(refresh: refresh)
            withAnimation(.snappy) { accounts = list; error = nil }
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func use(_ a: AccountUsage) {
        guard let api = store.api, busy == nil else { return }
        busy = a.id
        Task {
            do {
                try await api.switchAccount(a)
                _ = await store.refresh()
                busy = nil
                dismiss()
            } catch {
                busy = nil
                self.error = error.localizedDescription
            }
        }
    }

    private func relogin(_ a: AccountUsage) {
        guard let api = store.api, let id = a.accountId, busy == nil else { return }
        busy = a.id
        Task {
            do {
                try await api.reloginAccount(id)
                withAnimation(.snappy) { note = "Taskdesk signs \(a.title) in again by itself; its own task shows how it goes."; error = nil }
            } catch {
                self.error = error.localizedDescription
            }
            busy = nil
        }
    }
}

private struct StateBadge: View {
    let account: AccountUsage

    var body: some View {
        let (text, bad): (String, Bool) = {
            switch account.effectiveState {
            case "limited": return ("Limited", true)
            case "problem": return ("Skipped", true)
            case "rejected": return ("Token rejected", true)
            case "no-token": return ("No token", true)
            default: return (account.active == true ? "In use" : "OK", false)
            }
        }()
        Text(text).font(.caption.weight(.semibold))
            .padding(.horizontal, 8).frame(minHeight: 20)
            .background(bad ? Palette.dangerSoft : (account.active == true ? Palette.ink : Palette.surfaceStrong), in: Capsule())
            .foregroundStyle(bad ? Palette.danger : (account.active == true ? Palette.onInk : Palette.inkMuted))
            .fixedSize()
    }
}

private struct UsageBar: View {
    let label: String
    let window: AccountUsage.Window?

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(alignment: .firstTextBaseline) {
                Text(label).font(.caption.weight(.medium)).foregroundStyle(Palette.inkMuted)
                Spacer()
                if let w = window {
                    if let r = w.resetsAt, r > Date().timeIntervalSince1970 * 1000 {
                        Text("resets \(resetText(r))").font(.caption).foregroundStyle(Palette.inkFaint)
                    }
                    Text("\(Int(w.pct.rounded()))%").font(.caption.weight(.semibold).monospacedDigit()).foregroundStyle(w.pct >= 90 ? Palette.danger : Palette.ink)
                } else {
                    Text("not checked yet").font(.caption).foregroundStyle(Palette.inkFaint)
                }
            }
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Palette.surfaceStrong)
                    if let w = window {
                        Capsule().fill(w.pct >= 90 ? Palette.danger : Palette.ink)
                            .frame(width: max(4, g.size.width * min(1, max(0, w.pct / 100))))
                    }
                }
            }
            .frame(height: 6)
        }
    }
}

/// "03:00" today, "Fri 03:00" within a week, else "21 Nov".
private func resetText(_ ms: Double) -> String {
    let d = Date(timeIntervalSince1970: ms / 1000)
    let cal = Calendar.current
    if cal.isDateInToday(d) { return d.formatted(date: .omitted, time: .shortened) }
    if d.timeIntervalSinceNow < 6 * 86400 { return d.formatted(.dateTime.weekday(.abbreviated).hour().minute()) }
    return d.formatted(.dateTime.day().month(.abbreviated))
}
