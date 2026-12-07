import AuthenticationServices
import LocalAuthentication
import SwiftUI

/// Taskdesk as an iOS password manager (AutoFill credential provider, docs/passwords.md "On the phone"). It reads the
/// vaults the app last saw (PwShared: sealed fields only, no network) and opens the one login picked with Face ID:
/// this phone's Secure Enclave key opens the vault's keep copy, its key the username and password. Nothing is cached
/// in the clear.
final class CredentialProviderViewController: ASCredentialProviderViewController {
    private var host: UIHostingController<PickView>?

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

    private func show(sites: [String], configuring: Bool = false) {
        let v = PickView(page: PwShared.page(), sites: sites, configuring: configuring, pick: { [weak self] slug, id in
            Task { @MainActor in await self?.fill(vault: slug, item: id) }
        }, cancel: { [weak self] in
            if configuring { self?.extensionContext.completeExtensionConfigurationRequest() } else { self?.cancel() }
        })
        let h = UIHostingController(rootView: v)
        addChild(h)
        h.view.frame = view.bounds
        h.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(h.view)
        h.didMove(toParent: self)
        host?.view.removeFromSuperview()
        host?.removeFromParent()
        host = h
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
