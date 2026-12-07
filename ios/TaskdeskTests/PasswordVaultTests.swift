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

    func testSiteMatchAndGenerator() {
        XCTAssertTrue(PwShared.fits(["github.com"], "https://www.github.com/login"))
        XCTAssertTrue(PwShared.fits(["github.com"], "gist.github.com"))
        XCTAssertFalse(PwShared.fits(["github.com"], "github.com.evil.example"))
        let p = PwCrypto.generate()
        XCTAssertEqual(p.count, 24)
        XCTAssertNotNil(p.rangeOfCharacter(from: .decimalDigits))
    }
}
