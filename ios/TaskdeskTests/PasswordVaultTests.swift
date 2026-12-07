import CryptoKit
import XCTest
@testable import Taskdesk

/// The phone's half of Taskdesk's own vaults (server/pwstore.ts): server/pwfield.cases.json (made by
/// server/pwstore.test.ts) opens here the way PasswordVaults.swift does it: the keep box gives the vault's token, its
/// key opens the field. And a field sealed here opens again with the same key (what the server stores).
final class PasswordVaultTests: XCTestCase {
    struct Cases: Decodable { var person: String; var vault: String; var item: String; var field: String; var plain: String; var publicKey: String; var phonePrivate: String; var keep: PwSealed; var sealed: PwSealed }

    private func cases() throws -> Cases {
        let url = try XCTUnwrap(Bundle(for: PasswordVaultTests.self).url(forResource: "pwfield.cases", withExtension: "json"))
        return try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url))
    }

    func testOpensTheServersVault() throws {
        let c = try cases()
        let phone = try P256.KeyAgreement.PrivateKey(rawRepresentation: XCTUnwrap(Data(base64Encoded: c.phonePrivate)))
        let tokenData = try Sealing.open(v: c.keep.v, epk: c.keep.epk, box: c.keep.box, recipient: phone.publicKey.x963Representation, .keep, person: c.person, vault: c.vault) { try phone.sharedSecretFromKeyAgreement(with: $0) }
        let vault = PwVault(slug: c.vault, name: "Cases", level: "approval", publicKey: c.publicKey, keep: c.keep, from: nil, items: [])
        let key = try PwCrypto.key(fromToken: String(decoding: tokenData, as: UTF8.self), person: c.person, vault: vault)
        XCTAssertEqual(try PwCrypto.open(c.sealed, key: key, person: c.person, vault: c.vault, item: c.item, field: c.field), c.plain)
        // Another item's AAD does not open it.
        XCTAssertThrowsError(try PwCrypto.open(c.sealed, key: key, person: c.person, vault: c.vault, item: "x", field: c.field))
        // A token of another person is refused.
        XCTAssertThrowsError(try PwCrypto.key(fromToken: String(decoding: tokenData, as: UTF8.self), person: "someone", vault: vault))
        // Sealed here, as the server will store it.
        let s = try PwCrypto.seal("new-secret", vault: vault, person: c.person, item: c.item, field: "password")
        XCTAssertEqual(s.kid, PwCrypto.keyCode(c.publicKey))
        XCTAssertEqual(try PwCrypto.open(s, key: key, person: c.person, vault: c.vault, item: c.item, field: "password"), "new-secret")
    }

    /// A login saved from Safari or an app (the AutoFill extension's SaveView): sealed here to the vault, opened with its key.
    func testSavesALoginSealedToTheVault() throws {
        let c = try cases()
        let phone = try P256.KeyAgreement.PrivateKey(rawRepresentation: XCTUnwrap(Data(base64Encoded: c.phonePrivate)))
        let tokenData = try Sealing.open(v: c.keep.v, epk: c.keep.epk, box: c.keep.box, recipient: phone.publicKey.x963Representation, .keep, person: c.person, vault: c.vault) { try phone.sharedSecretFromKeyAgreement(with: $0) }
        let empty = PwVault(slug: c.vault, name: "Cases", level: "approval", publicKey: c.publicKey, keep: c.keep, from: nil, items: [])
        let key = try PwCrypto.key(fromToken: String(decoding: tokenData, as: UTF8.self), person: c.person, vault: empty)
        func field(_ b: [String: Any], _ f: String) throws -> PwSealed {
            let m = try XCTUnwrap((b["fields"] as? [String: [String: Any]])?[f])
            return PwSealed(v: m["v"] as! Int, epk: m["epk"] as! String, box: m["box"] as! String, kid: m["kid"] as! String)
        }
        XCTAssertEqual(PwSave.url(for: "https://www.github.com/login"), "https://github.com")
        // A new login: its own id (in every field's AAD), both fields sealed, nothing in the clear.
        let b = try PwSave.body(person: c.person, vault: empty, title: "", url: "https://example.com", user: " casey ", password: "s3cret-pw")
        let id = try XCTUnwrap(b["id"] as? String)
        XCTAssertEqual(id.count, 26)
        XCTAssertEqual(b["title"] as? String, "example.com")
        XCTAssertEqual(b["urls"] as? [String], ["https://example.com"])
        XCTAssertFalse(String(decoding: try JSONSerialization.data(withJSONObject: b), as: UTF8.self).contains("s3cret-pw"))
        XCTAssertEqual(try PwCrypto.open(field(b, "password"), key: key, person: c.person, vault: c.vault, item: id, field: "password"), "s3cret-pw")
        XCTAssertEqual(try PwCrypto.open(field(b, "username"), key: key, person: c.person, vault: c.vault, item: id, field: "username"), "casey")
        // The same site and username again: only the new password, for the login already there.
        let item = PwItem(id: id, kind: "login", title: "Example", urls: ["https://example.com"], hosts: ["example.com"], folder: nil, last4: nil, exp: nil, updatedAt: 0, archived: false, versions: 0, fields: ["username": try field(b, "username")])
        var v = empty
        v.items = [item]
        let userOf = { (it: PwItem) in it.fields["username"].flatMap { try? PwCrypto.open($0, key: key, person: c.person, vault: c.vault, item: it.id, field: "username") } }
        XCTAssertEqual(PwSave.existing(v, site: "login.example.com", user: "CASEY", userOf: userOf)?.id, id)
        XCTAssertNil(PwSave.existing(v, site: "example.com", user: "someone", userOf: userOf))
        XCTAssertNil(PwSave.existing(v, site: "other.example.org", user: "casey", userOf: userOf))
        let change = try PwSave.body(person: c.person, vault: v, title: "x", url: "https://example.com", user: "casey", password: "n3w-pw", existing: item)
        XCTAssertEqual(change["id"] as? String, id)
        XCTAssertNil(change["title"])
        XCTAssertNil(change["urls"])
        XCTAssertEqual((change["fields"] as? [String: Any])?.keys.sorted(), ["password"])
        XCTAssertEqual(try PwCrypto.open(field(change, "password"), key: key, person: c.person, vault: c.vault, item: id, field: "password"), "n3w-pw")
        XCTAssertThrowsError(try PwSave.body(person: c.person, vault: v, title: "x", url: nil, user: "u", password: ""))
        XCTAssertEqual(PwSave.suggested(PwPage(person: c.person, vaults: [empty, v]), site: "example.com")?.items.count, 1)
    }

    func testSiteMatchAndGenerator() {
        XCTAssertTrue(PwShared.fits(["github.com"], "https://www.github.com/login"))
        XCTAssertTrue(PwShared.fits(["github.com"], "gist.github.com"))
        XCTAssertFalse(PwShared.fits(["github.com"], "github.com.evil.example"))
        let p = PwCrypto.generate()
        XCTAssertEqual(p.count, 24)
        XCTAssertNotNil(p.rangeOfCharacter(from: .decimalDigits))
    }
}
