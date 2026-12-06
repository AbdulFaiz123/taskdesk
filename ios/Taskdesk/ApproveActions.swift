import CryptoKit
import LocalAuthentication
import SwiftUI

/// What each kind of approval does on Approve (Face ID) and Deny, in one place: the approval popup
/// (ApprovalPrompt.swift) and the pages in Settings (Protected, Your Mac) call the same code.
/// Every approve returns what to tell the person, or nil when Face ID was cancelled (nothing happened).
@MainActor
enum ApproveActions {
    typealias Note = (ok: Bool, text: String)

    // MARK: Protected connectors (server/vault.ts)

    /// Face ID reads the sign-in; it mints an access token at the provider (read only, or with writing), which goes to Taskdesk.
    static func connector(api: API, _ g: VaultGrant, _ page: VaultPage) async -> Note? {
        guard let acc = page.accounts.first(where: { $0.id == g.account }), let p = page.providers.first(where: { $0.id == acc.provider }) else {
            return await failed(api: api, path: "/api/vault/grants/\(g.id)", APIError.http(0, "This account is not set up on this phone."))
        }
        do {
            let write = g.mode == "write"
            let refresh = try await VaultKeychain.read(acc, reason: "\(write ? "Read and write" : "Read") access to \(acc.connector ?? acc.email) for \(g.minutes) min: \(g.reason)")
            // A read approval asks for this app's own read scopes, never the server's, and refuses a token with more.
            let scope = try write ? (p.access?["write"] ?? p.accessScope["read"] ?? "") : VaultOAuth.readScopes(p.id).joined(separator: " ")
            var t: VaultOAuth.Token
            do {
                t = try await VaultOAuth.token(p, ["grant_type": "refresh_token", "refresh_token": refresh, "scope": scope])
            } catch {
                // Writing may fall back to the sign-in's scopes (a provider that cannot narrow); reading never does.
                if p.id == "microsoft" || !write { throw error }
                t = try await VaultOAuth.token(p, ["grant_type": "refresh_token", "refresh_token": refresh])
            }
            if !write && !VaultOAuth.onlyReads(p.id, t.scope) { throw APIError.http(0, "The provider gave more than read access. Nothing was sent.") }
            if let rotated = t.refresh_token, rotated != refresh { try? VaultKeychain.save(rotated, for: acc) }
            guard let access = t.access_token else { throw APIError.http(0, "The provider gave no access token.") }
            _ = try await api.send("/api/vault/grants/\(g.id)/approve", method: "POST", body: ["accessToken": access, "expiresIn": t.expires_in ?? 3600, "scope": t.scope ?? scope], timeout: 20)
            return (true, "Approved until \(Date().addingTimeInterval(Double(g.minutes * 60)).formatted(date: .omitted, time: .shortened)).")
        } catch VaultKeychain.Failure.cancelled {
            return nil
        } catch { return await failed(api: api, path: "/api/vault/grants/\(g.id)", error) }
    }

    // MARK: Website logins, cards and 1Password changes (server/sitelogins.ts, server/itemlogins.ts)

    /// The text Face ID shows for a login request.
    static func loginReason(_ g: LoginGrantItem) -> String {
        if let s = g.shown {
            if s.kind == "logins-change" { return "\(ShownChange.lines(s)?.first ?? "Change in 1Password"): \(s.reason)" }
            if let c = s.card { return "Pay on \((s.sites ?? []).joined(separator: ", "))\(c.amount.isEmpty ? "" : " (\(c.amount))") with \(s.items?.first.map(itemLabel) ?? "a card"): \(s.reason)" }
            return "Login for \((s.sites ?? []).joined(separator: ", ")) (\(Set((s.items ?? []).map { s.vaultName($0.vault) }).sorted().joined(separator: ", "))\(g.opens.isEmpty ? "" : "; opens \(g.opens.joined(separator: ", "))")): \(s.reason)"
        }
        return g.kind == "card" ? "Pay on \(g.sites.joined(separator: ", "))\(g.amount.map { " (\($0))" } ?? "") with \(g.items.first?.title ?? "a card"): \(g.reason)" : "Login for \(g.sites.joined(separator: ", ")) (opens \(g.opens.joined(separator: ", "))): \(g.reason)"
    }

    /// A change is approved only from its signed text; one the server sends without one cannot be shown truly.
    static func loginCannotShow(_ g: LoginGrantItem) -> Bool {
        g.kind == "change" && (g.shown == nil || g.shown.flatMap { $0.kind == "logins-change" ? ShownChange.lines($0) : nil } == nil)
    }

    /// Face ID once, then each sealed token of the request opens here and goes to Taskdesk for this request only.
    static func login(api: API, _ g: LoginGrantItem, _ page: WebLoginsPage) async -> Note? {
        // A token this phone knows as an item vault's (or its own token of a vault it added) never goes to Taskdesk,
        // whatever the request says: only on-request tokens are handed over (docs/logins.md).
        ItemVaults.learn(page)
        if let slug = ItemVaults.refused(page.person, Array((g.sealed ?? [:]).keys)) {
            return await failed(api: api, path: "/api/vault/logins/\(g.id)", APIError.http(0, "This request asks for the token of \(g.vaultNames?[slug] ?? slug), which never leaves this phone. Refused."))
        }
        let ctx = LAContext()
        let shown = g.shown
        let reason = loginReason(g)
        ctx.localizedReason = reason
        do {
            try await ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
        } catch { return nil }
        do {
            var body: [String: Any] = ["rev": g.rev ?? 1]
            var afterChange: [String] = []
            if g.kind == "change" {
                guard let s = shown, ShownChange.lines(s) != nil, let text = g.signText else { throw APIError.http(0, "This change has no text to sign: update Taskdesk on the server.") }
                if let mine = try await changeHere(s, g, page: page, ctx: ctx) {
                    // Made here with this phone's own token: only the outcome goes to Taskdesk.
                    body["result"] = mine
                    // The list shows the change at once (the Mac may be offline): this phone reads it again.
                    if mine["ok"] as? Bool == true {
                        afterChange = (try? JSONSerialization.jsonObject(with: Data((s.change ?? "").utf8)) as? [String: Any]).map { c in [c["vault"] as? String, c["to"] as? String].compactMap { $0 } } ?? []
                    }
                } else {
                    // No token for this vault on this phone: the paired Mac checks this signature and runs exactly it.
                    body["text"] = text
                    body["signature"] = try MacGuardKey.sign(data: shownBytes(text), context: ctx)
                }
            } else {
                var tokens: [String: String] = [:]
                // Only the vaults the card named (`opens` is drawn from these same boxes).
                for (slug, s) in g.sealed ?? [:] {
                    guard let s else { throw APIError.http(0, "\(g.vaultNames?[slug] ?? slug) is not set up for this phone: run the setup on the computer again.") }
                    tokens[slug] = try LoginsKey.open(s, .release, person: page.person, vault: slug, context: ctx)
                }
                // One item per approval: this phone reads exactly the signed items from 1Password itself (its own token
                // of their vault) and checks each against what was shown.
                var items: [String: Any] = [:]
                var opened: [String: String] = [:]
                var missing = false
                for i in shown?.items ?? [] {
                    guard let st = g.itemTokens?[i.vault], let name = shown?.vaults[i.vault]?.name else { missing = true; continue }
                    let token = try opened[i.vault] ?? LoginsKey.open(st, .keep, person: page.person, vault: i.vault, context: ctx)
                    opened[i.vault] = token
                    let got = try await OnePassword.shared.read(token: token, vault: name, id: i.id)
                    items["\(i.vault)/\(i.id)"] = try LoginsKey.checked(got, i, card: shown?.card != nil)
                }
                opened.removeAll()
                if missing, shown != nil, let text = g.signText {
                    // Items of a vault this phone has no token for: the paired Mac reads them (it checks the signature).
                    body["text"] = text
                    if let sig = try? MacGuardKey.sign(data: shownBytes(text), context: ctx) { body["signature"] = sig }
                }
                if tokens.isEmpty && items.isEmpty && body["signature"] == nil { throw APIError.http(0, "This phone has no token for these logins yet: run the logins setup on the computer (--item, or --phone for vaults set up before).") }
                body["tokens"] = tokens
                body["items"] = items
            }
            let data = try await api.send("/api/vault/logins/\(g.id)/approve", method: "POST", body: body, timeout: 90)
            if !afterChange.isEmpty { _ = await syncLists(api: api, page: page, only: afterChange, ctx: ctx) }
            let result = body["result"] as? [String: Any]
            body.removeAll()
            let state = ((try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["grant"] as? [String: Any])?["state"] as? String
            if g.kind == "change" {
                if let r = result { return r["ok"] as? Bool == true ? (true, "Done in 1Password.") : (false, "1Password refused the change: \(r["error"] as? String ?? "unknown")") }
                return state == "approving" || state == "ended" ? (true, "Approved. Your computer makes the change.") : (false, "The change could not be handed to the computer.")
            }
            return state == "active" ? (true, g.kind == "card" ? "Approved for one payment." : "Approved for \(g.minutes / 60) hours.") : (false, g.kind == "card" ? "Approved, but the card could not be read." : "Approved, but no login could be fetched.")
        } catch { return await failed(api: api, path: "/api/vault/logins/\(g.id)", error) }
    }

    /// Makes a signed change here, when this phone has the token of every vault it touches: the change as the text
    /// names it, the values it names only by hash (checked against those hashes), and the item still as shown.
    /// nil: no token here (the paired Mac makes it instead).
    private static func changeHere(_ s: Shown, _ g: LoginGrantItem, page: WebLoginsPage, ctx: LAContext) async throws -> [String: Any]? {
        guard let text = s.change, var change = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], let vault = change["vault"] as? String else { return nil }
        let slugs = [vault] + ((change["op"] as? String) == "move" ? [change["to"] as? String ?? ""] : [])
        var vaults: [String: [String: String]] = [:]
        for slug in slugs {
            guard let st = g.itemTokens?[slug], let name = s.vaults[slug]?.name else { return nil }
            vaults[slug] = ["token": try LoginsKey.open(st, .keep, person: page.person, vault: slug, context: ctx), "name": name]
        }
        var secrets: [String: String] = [:]
        if var f = change["fields"] as? [String: Any] {
            // The same hash as the server's secretHash (server/itemlogins.ts): domain-separated per kind.
            let hex = { (kind: String, v: String) in SHA256.hash(data: Data("taskdesk-logins/\(kind)/v1\n\(v)".utf8)).map { String(format: "%02x", $0) }.joined() }
            for (field, key) in [("password", "passwordSha256"), ("otp", "otpSha256")] {
                guard let want = f[key] as? String else { continue }
                guard let v = g.changeSecrets?[field], hex(field, v) == want else { throw APIError.http(0, "The change's \(field) does not match what was signed. Nothing was changed.") }
                secrets[field] = v
                f.removeValue(forKey: key)
            }
            change["fields"] = f
        }
        let before: [String: Any]? = s.before.map { ["title": $0.title] }
        defer { vaults.removeAll() }
        return try await OnePassword.shared.change(vaults: vaults, change: change, secrets: secrets, before: before)
    }

    /// Reads the lists of the vaults this iPhone holds a token for and sends them to Taskdesk (with a context that
    /// already passed Face ID). One line per vault.
    static func syncLists(api: API, page: WebLoginsPage, only: [String]?, ctx: LAContext) async -> (ok: Bool, lines: [String]) {
        guard let tokens = page.listTokens else { return (true, []) }
        var lines: [String] = []
        var ok = true
        for slug in tokens.keys.sorted() where only?.contains(slug) ?? true {
            guard let box = tokens[slug], let v = page.vaults.first(where: { $0.slug == slug }) else { continue }
            do {
                let token = try LoginsKey.open(box, .keep, person: page.person, vault: slug, context: ctx)
                let r = try await sendList(api: api, person: page.person, slug: slug, name: v.name, token: token)
                if let f = r.failed { ok = false; lines.append("\(v.name): \(r.items) logins, some not read yet (\(f.prefix(80)))") } else { lines.append("\(v.name): \(r.items) logins") }
            } catch {
                ok = false
                lines.append("\(v.name): \(error.localizedDescription)")
            }
        }
        return (ok, lines)
    }

    // MARK: SMS codes (server/smscode.ts)

    static func sms(api: API, _ r: SMSRequest, code: String, typed: Bool, sender: String?) async -> Note? {
        let ctx = LAContext()
        do {
            guard try await ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Send the SMS code to \(r.site): \(r.reason)") else { return nil }
        } catch { return nil }
        do {
            var body: [String: Any] = ["code": code, "via": typed ? "typed" : "automation"]
            if let sender { body["sender"] = sender }
            _ = try await api.send("/api/vault/sms/\(r.id)/approve", method: "POST", body: body, timeout: 20)
            SMSInbox.remove(code)
            return (true, "Sent. The agent types it into \(r.host).")
        } catch { return (false, error.localizedDescription) }
    }

    // MARK: Your Mac (server/macguard.ts)

    static func mac(api: API, _ g: MacGrantItem) async -> Note? {
        do {
            let window = MacGuardKey.window
            let text = MacGuardKey.grantText(g, window: window)
            let reason = window == 0 ? "Let the server use your computer (\(g.scopeText)) for this step: \(g.reason)" : "Open your computer to the server for all tasks for \(MacGuardKey.windowText(window)): \(g.reason)"
            let signature = try await MacGuardKey.sign(text, reason: reason)
            _ = try await api.send("/api/vault/mac/\(g.id)/approve", method: "POST", body: ["text": text, "signature": signature], timeout: 40)
            return (true, window == 0 ? "Approved for this step." : "Your computer is open for all tasks until \(Date().addingTimeInterval(Double(window * 60)).formatted(date: .omitted, time: .shortened)).")
        } catch MacGuardKey.Failure.cancelled {
            return nil
        } catch { return (false, error.localizedDescription) }
    }

    // MARK: Failed (Face ID passed, the rest did not)

    /// Requests whose failure Taskdesk says can be tried again (not after a rate limit or a broken sign-in), by path.
    private(set) static var retryable: Set<String> = []

    /// Face ID passed but this phone could not do it (1Password, the network, the provider): Taskdesk ends the request
    /// with why (never a denial; the agent is told it may ask again) and returns the text to show, readable
    /// (server/vaulterrors.ts). Offline, the phone's own error.
    static func failed(api: API, path: String, _ error: Error) async -> Note {
        let raw = error.localizedDescription
        retryable.remove(path)
        guard let data = try? await api.send("\(path)/fail", method: "POST", body: ["error": raw], timeout: 20),
              let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return (false, raw) }
        if o["retry"] as? Bool != false { retryable.insert(path) }
        let text = ((o["grant"] as? [String: Any])?["error"] as? String) ?? raw
        return (false, text)
    }

    /// The person's "Try again" after a failure: Taskdesk opens the same request once more. Returns the new request's
    /// id, or the error to show.
    static func retry(api: API, path: String) async -> Result<String, Error> {
        do {
            let data = try await api.send("\(path)/retry", method: "POST", body: [:], timeout: 20)
            guard let id = ((try JSONSerialization.jsonObject(with: data) as? [String: Any])?["grant"] as? [String: Any])?["id"] as? String else {
                throw APIError.http(0, "Taskdesk did not open the request again.")
            }
            retryable.remove(path)
            return .success(id)
        } catch { return .failure(error) }
    }

    // MARK: Deny

    /// The deny call of each kind (no Face ID: saying no needs no proof).
    static func deny(api: API, path: String) async -> Note? {
        do {
            _ = try await api.send("\(path)/deny", method: "POST", body: [:], timeout: 20)
            return nil
        } catch { return (false, error.localizedDescription) }
    }
}
