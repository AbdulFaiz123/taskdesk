import AuthenticationServices
import LocalAuthentication
import SwiftUI

/// Taskdesk as an iOS password manager (AutoFill credential provider, docs/passwords.md "On the phone"). It reads the
/// vaults the app last saw (PwShared: sealed fields only, no network) and opens the one login picked with Face ID:
/// this phone's Secure Enclave key opens the vault's keep copy, its key the username and password. Nothing is cached
/// in the clear. From iOS 26.2 it also saves new logins (SaveView): sealed here to the vault's key, sent by the app.
final class CredentialProviderViewController: ASCredentialProviderViewController {
    private var host: UIHostingController<AnyView>?

    override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) {
        show(sites: serviceIdentifiers.map(\.identifier))
    }

    override func provideCredentialWithoutUserInteraction(for credentialIdentity: ASPasswordCredentialIdentity) {
        // Every fill needs Face ID.
        extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.userInteractionRequired.rawValue))
    }

    override func prepareInterfaceToProvideCredential(for credentialIdentity: ASPasswordCredentialIdentity) {
        let parts = (credentialIdentity.recordIdentifier ?? "").split(separator: "/").map(String.init)
        show(sites: [credentialIdentity.serviceIdentifier.identifier])
        guard parts.count == 2 else { return }
        Task { @MainActor in await fill(vault: parts[0], item: parts[1]) }
    }

    override func prepareInterfaceForExtensionConfiguration() {
        show(sites: [], configuring: true)
    }

    // Saving (iOS 26.2+): iOS hands over a login typed into Safari or an app. Saving needs the person: the sheet shows
    // the login and the vault, Face ID approves, then the fields are sealed here to the vault's key.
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
        mount(UIHostingController(rootView: AnyView(v)))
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

    private func mount(_ h: UIHostingController<AnyView>) {
        addChild(h)
        h.view.frame = view.bounds
        h.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(h.view)
        h.didMove(toParent: self)
        host?.view.removeFromSuperview()
        host?.removeFromParent()
        host = h
    }

    private func show(sites: [String], configuring: Bool = false) {
        let v = PickView(page: PwShared.page(), sites: sites, configuring: configuring, pick: { [weak self] slug, id in
            Task { @MainActor in await self?.fill(vault: slug, item: id) }
        }, cancel: { [weak self] in
            if configuring { self?.extensionContext.completeExtensionConfigurationRequest() } else { self?.cancel() }
        })
        mount(UIHostingController(rootView: AnyView(v)))
    }

    private func cancel() {
        extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.userCanceled.rawValue))
    }

    @MainActor private func fill(vault slug: String, item id: String) async {
        guard let page = PwShared.page(), let blob = PwShared.keyBlob(),
              let v = page.vaults.first(where: { $0.slug == slug }), let it = v.items.first(where: { $0.id == id }), let pw = it.fields["password"] else {
            extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.credentialIdentityNotFound.rawValue))
            return
        }
        let ctx = LAContext()
        do {
            try await ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Fill \(it.title)")
            let token = try PwCrypto.openKeep(v, person: page.person, blob: blob, context: ctx)
            let key = try PwCrypto.key(fromToken: token, person: page.person, vault: v)
            let user = try it.fields["username"].map { try PwCrypto.open($0, key: key, person: page.person, vault: v.slug, item: it.id, field: "username") } ?? ""
            let password = try PwCrypto.open(pw, key: key, person: page.person, vault: v.slug, item: it.id, field: "password")
            extensionContext.completeRequest(withSelectedCredential: ASPasswordCredential(user: user, password: password), completionHandler: nil)
        } catch {
            extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain, code: ASExtensionError.failed.rawValue, userInfo: [NSLocalizedDescriptionKey: error.localizedDescription]))
        }
    }
}

/// The list iOS shows: the logins for the site first, then a search over all of them.
struct PickView: View {
    let page: PwPage?
    let sites: [String]
    let configuring: Bool
    let pick: (String, String) -> Void
    let cancel: () -> Void
    @State private var query = ""

    private struct Row: Identifiable { var vault: PwVault; var item: PwItem; var id: String { "\(vault.slug)/\(item.id)" } }

    private var rows: [Row] {
        (page?.vaults ?? []).flatMap { v in v.items.map { Row(vault: v, item: $0) } }
    }

    var body: some View {
        NavigationStack {
            List {
                if configuring {
                    Section { Text("Taskdesk fills your passwords. Open Taskdesk › Settings › Protected › Passwords once with Face ID so iOS knows your logins.") }
                } else if page == nil {
                    Section { Text("Open Taskdesk › Settings › Protected › Passwords once, then try again.").foregroundStyle(.secondary) }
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
            .navigationTitle("Taskdesk")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(configuring ? "Done" : "Cancel", action: cancel) } }
        }
    }

    private func row(_ r: Row) -> some View {
        Button { pick(r.vault.slug, r.item.id) } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(r.item.title).foregroundStyle(.primary)
                Text("\(r.item.hosts.first ?? "") · \(r.vault.name)").font(.caption).foregroundStyle(.secondary)
            }
        }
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
