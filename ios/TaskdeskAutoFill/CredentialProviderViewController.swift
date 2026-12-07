import AuthenticationServices
import LocalAuthentication
import SwiftUI

/// Taskdesk as an iOS password manager (AutoFill credential provider, docs/passwords.md "On the phone"). It reads the
/// vaults the app last saw (PwShared: sealed fields only, no network) and opens the one login picked with Face ID:
/// this phone's Secure Enclave key opens the vault's keep copy, its key the username, password or one-time code.
/// Nothing is cached in the clear. It fills passwords, verification codes (iOS 18+, `ProvidesOneTimeCodes`) and text
/// from the AutoFill menu (iOS 18+, `ProvidesTextToInsert`), and from iOS 26.2 saves new logins (SaveView).
///
/// A fill never closes the sheet on a failure: the list stays with the reason on top (`FillModel.error`), so a
/// cancelled Face ID or a vault that does not open here can be seen and tried again. Face ID starts only once the
/// sheet is on screen (`viewDidAppear`): asked earlier, iOS refuses it and the sheet closed at once.
final class CredentialProviderViewController: ASCredentialProviderViewController {
    private var host: UIHostingController<AnyView>?
    private let model = FillModel()
    private var onScreen = false
    private var queued: (() -> Void)?

    // MARK: Lists

    override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) {
        show(.password, sites: serviceIdentifiers.map(\.identifier))
    }

    /// iOS 17+ asks this way when the page could also take a passkey: Taskdesk offers its passwords.
    override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier], requestParameters: ASPasskeyCredentialRequestParameters) {
        show(.password, sites: serviceIdentifiers.map(\.identifier))
    }

    @available(iOS 18.0, *)
    override func prepareOneTimeCodeCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) {
        show(.code, sites: serviceIdentifiers.map(\.identifier))
    }

    /// Long-press a field › AutoFill › Passwords: pick a login, then its username, password or code to insert.
    @available(iOS 18.0, *)
    override func prepareInterfaceForUserChoosingTextToInsert() {
        show(.text, sites: [])
    }

    override func prepareInterfaceForExtensionConfiguration() {
        show(.configure, sites: [])
    }

    // MARK: A suggestion above the keyboard

    override func provideCredentialWithoutUserInteraction(for credentialRequest: ASCredentialRequest) {
        // Every fill needs Face ID.
        extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.userInteractionRequired.rawValue))
    }

    override func prepareInterfaceToProvideCredential(for credentialRequest: ASCredentialRequest) {
        let identity = credentialRequest.credentialIdentity
        var mode = Mode.password
        if #available(iOS 18.0, *), credentialRequest.type == .oneTimeCode { mode = .code }
        else if credentialRequest.type != .password {
            // Passkeys are not in Taskdesk's vaults yet.
            extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.credentialIdentityNotFound.rawValue))
            return
        }
        show(mode, sites: [identity.serviceIdentifier.identifier])
        let parts = (identity.recordIdentifier ?? "").split(separator: "/").map(String.init)
        guard parts.count == 2 else { return }
        whenOnScreen { [weak self] in Task { @MainActor in await self?.fill(mode, vault: parts[0], item: parts[1]) } }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        onScreen = true
        let q = queued
        queued = nil
        q?()
    }

    private func whenOnScreen(_ f: @escaping () -> Void) {
        if onScreen { f() } else { queued = f }
    }

    // MARK: Saving (iOS 26.2+)

    // iOS hands over a login typed into Safari or an app. Saving needs the person: the sheet shows the login and the
    // vault, Face ID approves, then the fields are sealed here to the vault's key.
    @available(iOS 26.2, *)
    override func performWithoutUserInteractionIfPossible(savePasswordRequest: ASSavePasswordRequest) {
        // A generated password filled into a form not sent yet: no question now, the save after the form comes next.
        let code: ASExtensionError.Code = savePasswordRequest.event == .generatedPasswordFilled ? .userCanceled : .userInteractionRequired
        extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: code.rawValue))
    }

    @available(iOS 26.2, *)
    override func prepareInterface(for savePasswordRequest: ASSavePasswordRequest) {
        let site = savePasswordRequest.serviceIdentifier.identifier
        let c = savePasswordRequest.credential
        let v = SaveView(page: PwShared.page(), site: site, title: savePasswordRequest.title ?? PwShared.hostOf(site), user: c.user, password: c.password, save: { [weak self] slug, title, user in
            await self?.save(vault: slug, site: site, title: title, user: user, password: c.password)
        }, cancel: { [weak self] in self?.cancel() })
        mount(AnyView(v))
    }

    /// Face ID, then the sealed save: a login already in that vault for the site and username gets the new password.
    @available(iOS 26.2, *)
    @MainActor private func save(vault slug: String, site: String, title: String, user: String, password: String) async -> String? {
        guard let page = PwShared.page(), let v = page.vaults.first(where: { $0.slug == slug }) else { return "This vault is not on this phone yet. Open Taskdesk once." }
        let ctx = LAContext()
        do { try await ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Save \(title.isEmpty ? user : title) to \(v.name)") } catch { return nil }
        do {
            var existing: PwItem?
            if v.keep != nil, let blob = PwShared.keyBlob(), let token = try? PwCrypto.openKeep(v, person: page.person, blob: blob, context: ctx),
               let key = try? PwCrypto.key(fromToken: token, person: page.person, vault: v) {
                let open = { (it: PwItem, f: String) in it.fields[f].flatMap { try? PwCrypto.open($0, key: key, person: page.person, vault: v.slug, item: it.id, field: f) } }
                existing = PwSave.existing(v, site: site, user: user) { open($0, "username") }
                if let e = existing, open(e, "password") == password { extensionContext.completeSavePasswordRequest(completionHandler: nil); return nil }
            }
            let body = try PwSave.body(person: page.person, vault: v, title: title, url: PwSave.url(for: site), user: user, password: password, existing: existing)
            PwShared.addLocally(body, user: user)
            PwShared.setPending(PwShared.pending() + [body])
            if let server = PwShared.server() { await PwShared.flush { try await PwSave.sendDirect($0, to: server) } }
            extensionContext.completeSavePasswordRequest(completionHandler: nil)
            return nil
        } catch { return error.localizedDescription }
    }

    // MARK: The sheet

    /// The hosting view is pinned to the sheet with constraints: iOS may size the sheet after this call, and a frame
    /// copied from a still empty view left the sheet blank.
    private func mount(_ root: AnyView) {
        let h = UIHostingController(rootView: root)
        host?.willMove(toParent: nil)
        host?.view.removeFromSuperview()
        host?.removeFromParent()
        addChild(h)
        h.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(h.view)
        NSLayoutConstraint.activate([
            h.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            h.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            h.view.topAnchor.constraint(equalTo: view.topAnchor),
            h.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        h.didMove(toParent: self)
        host = h
    }

    private func show(_ mode: Mode, sites: [String]) {
        let v = PickView(model: model, page: PwShared.page(), sites: sites, mode: mode, pick: { [weak self] slug, id in
            Task { @MainActor in await self?.fill(mode, vault: slug, item: id) }
        }, insert: { [weak self] text in
            if #available(iOS 18.0, *) { self?.extensionContext.completeRequest(withTextToInsert: text, completionHandler: nil) }
        }, cancel: { [weak self] in
            if mode == .configure { self?.extensionContext.completeExtensionConfigurationRequest() } else { self?.cancel() }
        })
        mount(AnyView(v))
    }

    private func cancel() {
        extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.userCanceled.rawValue))
    }

    // MARK: Filling

    @MainActor private func fill(_ mode: Mode, vault slug: String, item id: String) async {
        guard !model.busy else { return }
        guard let page = PwShared.page(), let blob = PwShared.keyBlob(),
              let v = page.vaults.first(where: { $0.slug == slug }), let it = v.items.first(where: { $0.id == id }) else {
            model.error = "This login is not on this phone yet. Open Taskdesk › Settings › Protected › Passwords once."
            return
        }
        model.busy = true
        defer { model.busy = false }
        let ctx = LAContext()
        do {
            try await ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Fill \(it.title)")
        } catch let e as LAError where [.userCancel, .systemCancel, .appCancel].contains(e.code) {
            return // the list stays; pick again or Cancel
        } catch {
            model.error = error.localizedDescription
            return
        }
        do {
            let token = try PwCrypto.openKeep(v, person: page.person, blob: blob, context: ctx)
            let key = try PwCrypto.key(fromToken: token, person: page.person, vault: v)
            let open = { (f: String) throws -> String? in try it.fields[f].map { try PwCrypto.open($0, key: key, person: page.person, vault: v.slug, item: it.id, field: f) } }
            switch mode {
            case .password:
                guard let password = try open("password") else { model.error = "“\(it.title)” has no password."; return }
                extensionContext.completeRequest(withSelectedCredential: ASPasswordCredential(user: try open("username") ?? "", password: password), completionHandler: nil)
            case .code:
                guard let otp = try open("otp") else { model.error = "“\(it.title)” has no one-time code."; return }
                let code = try PwTotp.code(otp)
                if #available(iOS 18.0, *) { extensionContext.completeOneTimeCodeRequest(using: ASOneTimeCodeCredential(code: code), completionHandler: nil) }
            case .text:
                var choices: [FillModel.Choice] = []
                if let u = try open("username"), !u.isEmpty { choices.append(.init(label: "Username", text: u, shown: u)) }
                if let p = try open("password"), !p.isEmpty { choices.append(.init(label: "Password", text: p, shown: String(repeating: "•", count: min(p.count, 12)))) }
                if let o = try open("otp"), let c = try? PwTotp.code(o) { choices.append(.init(label: "One-time code", text: c, shown: c)) }
                if choices.isEmpty { model.error = "“\(it.title)” has nothing to insert." } else { model.error = nil; model.choices = (it.title, choices) }
            case .configure:
                break
            }
        } catch {
            model.error = error.localizedDescription
        }
    }
}

enum Mode { case password, code, text, configure }

@MainActor final class FillModel: ObservableObject {
    struct Choice: Identifiable { var label: String; var text: String; var shown: String; var id: String { label } }
    @Published var error: String?
    @Published var busy = false
    @Published var choices: (title: String, list: [Choice])?
}

/// The list iOS shows: the logins for the site first, then a search over all of them.
struct PickView: View {
    @ObservedObject var model: FillModel
    let page: PwPage?
    let sites: [String]
    let mode: Mode
    let pick: (String, String) -> Void
    let insert: (String) -> Void
    let cancel: () -> Void
    @State private var query = ""

    private struct Row: Identifiable { var vault: PwVault; var item: PwItem; var id: String { "\(vault.slug)/\(item.id)" } }

    private var rows: [Row] {
        (page?.vaults ?? []).flatMap { v in
            v.items.filter { it in
                switch mode {
                case .password: return it.fields["password"] != nil
                case .code: return it.fields["otp"] != nil
                default: return true
                }
            }.map { Row(vault: v, item: $0) }
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if let c = model.choices { choose(c.title, c.list) } else { list }
            }
            .navigationTitle(mode == .code ? "Verification code" : "Taskdesk")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(mode == .configure ? "Done" : "Cancel", action: cancel) }
                if model.busy { ToolbarItem(placement: .confirmationAction) { ProgressView() } }
            }
        }
    }

    private var list: some View {
        List {
            if let e = model.error { Section { Label(e, systemImage: "exclamationmark.triangle").foregroundStyle(.red) } }
            if mode == .configure {
                Section { Text("Taskdesk fills your passwords and verification codes. Open Taskdesk › Settings › Protected › Passwords once with Face ID so iOS knows your logins.") }
            } else if page == nil {
                Section { Text("Open Taskdesk › Settings › Protected › Passwords once, then try again.").foregroundStyle(.secondary) }
            } else if rows.isEmpty {
                Section { Text(mode == .code ? "No login in your vaults has a one-time code yet. Add one in Taskdesk › Settings › Protected › Passwords." : "No logins on this phone yet. Open Taskdesk › Settings › Protected › Passwords once.").foregroundStyle(.secondary) }
            } else {
                let fit = rows.filter { r in sites.contains { PwShared.fits(r.item.hosts, $0) } }
                if !fit.isEmpty, query.isEmpty {
                    Section("For this site") { ForEach(fit) { row($0) } }
                }
                let all = rows.filter { query.isEmpty || $0.item.title.localizedCaseInsensitiveContains(query) || $0.item.hosts.contains { $0.localizedCaseInsensitiveContains(query) } }
                Section(query.isEmpty ? "All logins" : "Found") { ForEach(all.sorted { $0.item.title.localizedCaseInsensitiveCompare($1.item.title) == .orderedAscending }) { row($0) } }
            }
        }
        .searchable(text: $query)
    }

    private func choose(_ title: String, _ list: [FillModel.Choice]) -> some View {
        List {
            Section(title) {
                ForEach(list) { c in
                    Button { insert(c.text) } label: {
                        LabeledContent(c.label) { Text(c.shown).font(.body.monospaced()) }
                    }
                }
            }
            Section { Button("Back to the list") { model.choices = nil } }
        }
    }

    private func row(_ r: Row) -> some View {
        Button { pick(r.vault.slug, r.item.id) } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(r.item.title).foregroundStyle(.primary)
                Text("\(r.item.hosts.first ?? "") · \(r.vault.name)").font(.caption).foregroundStyle(.secondary)
            }
        }
        .disabled(model.busy)
    }
}

/// "Save to Taskdesk": the login iOS hands over, its title and username, and the vault. Save asks for Face ID.
struct SaveView: View {
    let page: PwPage?
    let site: String
    @State var title: String
    @State var user: String
    let password: String
    let save: (String, String, String) async -> String?
    let cancel: () -> Void
    @State private var vault = ""
    @State private var show = false
    @State private var busy = false
    @State private var error: String?

    init(page: PwPage?, site: String, title: String, user: String, password: String, save: @escaping (String, String, String) async -> String?, cancel: @escaping () -> Void) {
        self.page = page
        self.site = site
        _title = State(initialValue: title)
        _user = State(initialValue: user)
        self.password = password
        self.save = save
        self.cancel = cancel
        _vault = State(initialValue: page.flatMap { PwSave.suggested($0, site: site)?.slug } ?? "")
    }

    var body: some View {
        NavigationStack {
            Form {
                if let page, !page.vaults.isEmpty {
                    Section {
                        LabeledContent("Website", value: PwShared.hostOf(site))
                        TextField("Title", text: $title)
                        TextField("Username", text: $user).textInputAutocapitalization(.never).autocorrectionDisabled()
                        HStack {
                            Text("Password")
                            Spacer()
                            Text(show ? password : String(repeating: "•", count: min(password.count, 12))).foregroundStyle(.secondary).font(.body.monospaced())
                            Button(show ? "Hide" : "Show") { show.toggle() }.buttonStyle(.borderless)
                        }
                    }
                    Section {
                        Picker("Vault", selection: $vault) { ForEach(page.vaults) { Text($0.name).tag($0.slug) } }
                    } footer: {
                        if page.vaults.first(where: { $0.slug == vault })?.keep == nil { Text("This vault does not open on this phone, so the login is added as a new one.") }
                        else { Text("Sealed on this phone to the vault's key. A login already there for this site and username gets the new password.") }
                    }
                    if let error { Section { Text(error).foregroundStyle(.red) } }
                } else {
                    Section { Text("Open Taskdesk › Settings › Protected › Passwords once, then save again.").foregroundStyle(.secondary) }
                }
            }
            .navigationTitle("Save to Taskdesk")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Not now", action: cancel) }
                ToolbarItem(placement: .confirmationAction) {
                    if busy { ProgressView() } else {
                        Button("Save") {
                            busy = true
                            Task { error = await save(vault, title, user); busy = false }
                        }.disabled(vault.isEmpty || page == nil)
                    }
                }
            }
        }
    }
}
