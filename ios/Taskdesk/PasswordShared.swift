import AuthenticationServices
import CryptoKit
import Foundation
import LocalAuthentication
import Security

// Taskdesk's own vaults (server/pwstore.ts, docs/passwords.md), the part the app and its AutoFill extension
// (TaskdeskAutoFill) share. Every secret field of an item is sealed on its own to the vault's public key (the ECIES of
// server/sealed.ts with the AAD "taskdesk-pw/v1\n<person>\n<vault>\n<item>\n<field>"). The vault's private key is in
// its token (`tdv_` + base64url JSON {p, v, k}); this phone keeps a copy of every vault's token sealed to its Secure
// Enclave key for the purpose "keep" (`keep`), so it opens every vault itself after Face ID, whatever the vault's level.

struct PwSealed: Codable, Equatable { var v: Int; var epk: String; var box: String; var kid: String }
struct PwSyncFrom: Codable { var vault: String; var sync: Bool; var at: Double?; var error: String?; var count: Int? }
struct PwItem: Codable, Identifiable, Equatable {
    var id: String
    var kind: String
    var title: String
    var urls: [String]
    var hosts: [String]
    var folder: String?
    var last4: String?
    var exp: String?
    var updatedAt: Double
    var archived: Bool
    var versions: Int?
    var fields: [String: PwSealed]
}
struct PwVault: Codable, Identifiable {
    var slug: String
    var name: String
    var level: String
    var publicKey: String
    var keep: PwSealed?
    var from: PwSyncFrom?
    var items: [PwItem]
    var id: String { slug }
}
struct PwPage: Codable { var person: String; var vaults: [PwVault] }

enum PwCrypto {
    enum Failure: LocalizedError {
        case badToken, otherVault, noKey, notOnPhone(String)
        var errorDescription: String? {
            switch self {
            case .badToken: return "This vault's key is damaged."
            case .otherVault: return "This key belongs to another vault."
            case .noKey: return "Set up website logins on this phone first (Settings › Protected)."
            case let .notOnPhone(name): return "“\(name)” was made before this phone's key: it opens only on the phone it was made with."
            }
        }
    }

    /// The AAD of one field (pwstore.ts fieldAad).
    static func fieldAad(person: String, vault: String, item: String, field: String) throws -> Data {
        guard ![person, vault, item].contains(where: { $0.contains(where: \.isNewline) }) else { throw Sealing.Failure.badField }
        return Data("taskdesk-pw/v1\n\(person)\n\(vault)\n\(item)\n\(field)".utf8)
    }

    /// The code of a key (sealed.ts keyCode): a box names the key it was sealed to.
    static func keyCode(_ x963b64: String) -> String {
        guard let d = Data(base64Encoded: x963b64) else { return "" }
        let hex = SHA256.hash(data: d).map { String(format: "%02X", $0) }.joined()
        return stride(from: 0, to: 16, by: 4).map { i in String(hex.dropFirst(i).prefix(4)) }.joined(separator: "-")
    }

    /// The private key in a vault token, checked against the vault (person, slug, public key).
    static func key(fromToken token: String, person: String, vault: PwVault) throws -> P256.KeyAgreement.PrivateKey {
        guard token.hasPrefix("tdv_") else { throw Failure.badToken }
        var b = String(token.dropFirst(4)).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b.count % 4 != 0 { b += "=" }
        guard let d = Data(base64Encoded: b), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let p = o["p"] as? String, let v = o["v"] as? String, let k = o["k"] as? String else { throw Failure.badToken }
        guard p == person, v == vault.slug else { throw Failure.otherVault }
        var kb = k.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while kb.count % 4 != 0 { kb += "=" }
        guard let raw = Data(base64Encoded: kb), let priv = try? P256.KeyAgreement.PrivateKey(rawRepresentation: raw) else { throw Failure.badToken }
        guard priv.publicKey.x963Representation.base64EncodedString() == vault.publicKey else { throw Failure.otherVault }
        return priv
    }

    static func open(_ s: PwSealed, key: P256.KeyAgreement.PrivateKey, person: String, vault: String, item: String, field: String) throws -> String {
        let data = try Sealing.openRaw(v: s.v, epk: s.epk, box: s.box, recipient: key.publicKey.x963Representation, aad: try fieldAad(person: person, vault: vault, item: item, field: field)) { try key.sharedSecretFromKeyAgreement(with: $0) }
        return String(decoding: data, as: UTF8.self)
    }

    /// Seals a field to the vault's public key: the server only ever stores the box.
    static func seal(_ plain: String, vault: PwVault, person: String, item: String, field: String) throws -> PwSealed {
        guard let pk = Data(base64Encoded: vault.publicKey) else { throw Failure.badToken }
        let s = try Sealing.sealRaw(Data(plain.utf8), to: try P256.KeyAgreement.PublicKey(x963Representation: pk), aad: try fieldAad(person: person, vault: vault.slug, item: item, field: field))
        return PwSealed(v: Sealing.version, epk: s.epk.base64EncodedString(), box: s.box.base64EncodedString(), kid: keyCode(vault.publicKey))
    }

    /// Opens a vault's keep copy with this phone's Secure Enclave key (`blob`, its dataRepresentation; the context has
    /// passed Face ID) and returns the vault's token.
    static func openKeep(_ vault: PwVault, person: String, blob: Data, context: LAContext) throws -> String {
        guard let keep = vault.keep else { throw Failure.notOnPhone(vault.name) }
        let se = try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: blob, authenticationContext: context)
        guard keep.kid == keyCode(se.publicKey.x963Representation.base64EncodedString()) else { throw Failure.notOnPhone(vault.name) }
        let data = try Sealing.open(v: keep.v, epk: keep.epk, box: keep.box, recipient: se.publicKey.x963Representation, .keep, person: person, vault: vault.slug) { try se.sharedSecretFromKeyAgreement(with: $0) }
        return String(decoding: data, as: UTF8.self)
    }

    /// A new item id like the server's (26 of a-z0-9): the id is part of every field's AAD.
    static func newId() -> String {
        let abc = Array("abcdefghijklmnopqrstuvwxyz0123456789")
        return String((0 ..< 26).map { _ in abc[Int.random(in: 0 ..< abc.count)] })
    }

    /// A strong password (pwstore.ts generatePassword): letters, digits and symbols, each kind at least once.
    static func generate(length: Int = 24) -> String {
        let sets = [Array("abcdefghijkmnopqrstuvwxyz"), Array("ABCDEFGHJKLMNPQRSTUVWXYZ"), Array("23456789"), Array("-_.!@#%+=")]
        while true {
            let all = sets.flatMap { $0 }
            let s = (0 ..< length).map { _ in all[Int.random(in: 0 ..< all.count)] }
            if sets.allSatisfy({ set in s.contains(where: set.contains) }) { return String(s) }
        }
    }
}

/// What the AutoFill extension reads without the network: the vaults as the server gave them (sealed fields only) and
/// this phone's Secure Enclave key blob (usable only on this phone, only after Face ID). Both in the Keychain group the
/// app shares with the extension (`TDPasswordsKeychainGroup`).
enum PwShared {
    private static let service = "dev.taskdesk.passwords"

    static var group: String? {
        guard let g = Bundle.main.object(forInfoDictionaryKey: "TDPasswordsKeychainGroup") as? String, !g.isEmpty, !g.contains("$(") else { return nil }
        return g
    }

    private static func query(_ account: String) -> [String: Any]? {
        guard let group else { return nil }
        return [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account, kSecAttrAccessGroup as String: group]
    }

    private static func put(_ account: String, _ data: Data) {
        guard let q = query(account) else { return }
        let attrs: [String: Any] = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        if SecItemUpdate(q as CFDictionary, attrs as CFDictionary) == errSecItemNotFound {
            SecItemAdd(q.merging(attrs) { $1 } as CFDictionary, nil)
        }
    }

    private static func get(_ account: String) -> Data? {
        guard var q = query(account) else { return nil }
        q[kSecReturnData as String] = true
        var out: CFTypeRef?
        return SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }

    static func save(_ page: PwPage, keyBlob: Data?) {
        // Only what AutoFill fills: live logins with a password.
        var slim = page
        slim.vaults = page.vaults.map { v in
            var v = v
            v.items = v.items.filter { !$0.archived && $0.kind == "login" && $0.fields["password"] != nil }.map { i in
                var i = i
                i.fields = i.fields.filter { $0.key == "username" || $0.key == "password" }
                return i
            }
            return v
        }
        if let d = try? JSONEncoder().encode(slim) { put("page", d) }
        if let keyBlob { put("key", keyBlob) }
    }

    static func page() -> PwPage? { get("page").flatMap { try? JSONDecoder().decode(PwPage.self, from: $0) } }
    static func keyBlob() -> Data? { get("key") }

    static func clear() {
        for a in ["page", "key"] { if let q = query(a) { SecItemDelete(q as CFDictionary) } }
        ASCredentialIdentityStore.shared.removeAllCredentialIdentities { _, _ in }
    }

    /// The logins iOS offers above the keyboard (the usernames come from the opened vaults; nothing secret).
    static func publish(_ entries: [(host: String, user: String, record: String)]) {
        let store = ASCredentialIdentityStore.shared
        store.getState { state in
            guard state.isEnabled else { return }
            let ids = entries.map { ASPasswordCredentialIdentity(serviceIdentifier: ASCredentialServiceIdentifier(identifier: $0.host, type: .domain), user: $0.user, recordIdentifier: $0.record) }
            store.replaceCredentialIdentities(with: ids) { _, _ in }
        }
    }

    /// Whether a login's hosts fit a site iOS asks for (same host or a subdomain, either way).
    static func fits(_ hosts: [String], _ site: String) -> Bool {
        let s = hostOf(site)
        guard !s.isEmpty else { return false }
        return hosts.map(hostOf).contains { h in h == s || s.hasSuffix(".\(h)") || h.hasSuffix(".\(s)") }
    }

    static func hostOf(_ s: String) -> String {
        let t = s.trimmingCharacters(in: .whitespaces).lowercased()
        if let u = URL(string: t.contains("://") ? t : "https://\(t)"), let h = u.host { return h.hasPrefix("www.") ? String(h.dropFirst(4)) : h }
        return t
    }
}
