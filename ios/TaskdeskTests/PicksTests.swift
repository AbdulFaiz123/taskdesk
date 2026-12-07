import XCTest
@testable import Taskdesk

/// Elements picked in the preview, read back from a message: every case of web/picker.cases.json, the same cases
/// web/picker.test.ts runs against splitPicks (web/picker.ts).
final class PicksTests: XCTestCase {
    struct Cases: Decodable { var cases: [Case] }
    struct Case: Decodable { var name: String; var text: String; var body: String; var picks: [PickedBlock.Shown] }

    func testSharedCases() throws {
        let url = try XCTUnwrap(Bundle(for: PicksTests.self).url(forResource: "picker.cases", withExtension: "json"))
        let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)).cases
        XCTAssertGreaterThanOrEqual(cases.count, 5)
        for c in cases {
            let got = PickedBlock.split(c.text)
            XCTAssertEqual(got.body, c.body, c.name)
            XCTAssertEqual(got.picks, c.picks, c.name)
        }
    }

    func testHeadMatchesTheWeb() {
        XCTAssertEqual(PickedBlock.head, "Elements picked in the preview (each one's screenshot is the image named):")
    }
}

/// Where a preview loads from the phone, and what its row says (Previews.swift).
final class PreviewLinkTests: XCTestCase {
    let base = URL(string: "http://100.64.0.1:5272")

    func testTaskdeskFilesLoadFromThePhoneListener() {
        XCTAssertEqual(PreviewLink.resolve("/preview/abcdefghijklmnopqrstuv/index.html", base: base, mesh: false),
                       .web(URL(string: "http://100.64.0.1:5272/preview/abcdefghijklmnopqrstuv/index.html")!))
        // The Taskdesk network: the web view cannot send the node's secret.
        XCTAssertEqual(PreviewLink.resolve("/preview/abcdefghijklmnopqrstuv/index.html", base: base, mesh: true), .note(PreviewLink.viaNetwork))
        XCTAssertEqual(PreviewLink.resolve("/preview/abcdefghijklmnopqrstuv/", base: nil, mesh: false), .note(PreviewLink.unknown))
    }

    func testWebPagesLoadAsTheyAre() {
        let u = "https://box.tailXXXX.ts.net:8443/versions.html"
        XCTAssertEqual(PreviewLink.resolve(u, base: base, mesh: false), .web(URL(string: u)!))
        XCTAssertEqual(PreviewLink.resolve("https://claude.ai/public/artifacts/x", base: base, mesh: true), .web(URL(string: "https://claude.ai/public/artifacts/x")!))
    }

    func testThePersonsComputerIsANote() {
        for u in ["http://localhost:5173/", "http://127.0.0.1:3000/x", "http://[::1]:8080/", "http://app.localhost/", "http://0.0.0.0:4000"] {
            XCTAssertEqual(PreviewLink.resolve(u, base: base, mesh: false), .note(PreviewLink.onComputer), u)
        }
        XCTAssertEqual(PreviewLink.resolve("file:///tmp/x.html", base: base, mesh: false), .note(PreviewLink.unknown))
        XCTAssertEqual(PreviewLink.resolve("not a url", base: base, mesh: false), .note(PreviewLink.unknown))
    }

    func testRowText() {
        XCTAssertEqual(PreviewLink.name(url: "https://x.example/a", label: " Pricing v2 "), "Pricing v2")
        XCTAssertEqual(PreviewLink.name(url: "https://box.tailXXXX.ts.net:8443/versions.html", label: ""), "box:8443/versions.html")
        XCTAssertEqual(PreviewLink.detail("/preview/abcdefghijklmnopqrstuv/docs/My%20Plan.md"), "docs/My Plan.md")
        XCTAssertEqual(PreviewLink.detail("/preview/abcdefghijklmnopqrstuv/"), "Files of this task")
        let now = 1_800_000_000_000.0
        XCTAssertEqual(PreviewLink.ago(now - 10_000, now: now), "now")
        XCTAssertEqual(PreviewLink.ago(now - 5 * 60_000, now: now), "5 min")
        XCTAssertEqual(PreviewLink.ago(now - 2 * 3_600_000, now: now), "2 h")
        XCTAssertEqual(PreviewLink.ago(now - 3 * 86_400_000, now: now), "3 d")
    }

    func testTaskListReadsPreviews() throws {
        let json = #"{"id":"t","title":"x","cwd":"/tmp","status":"input","busy":false,"updatedAt":1,"previews":[{"url":"/preview/abcdefghijklmnopqrstuv/","label":"Plan","at":5},{"url":"https://x.example/"}]}"#
        let t = try JSONDecoder().decode(TaskItem.self, from: Data(json.utf8))
        XCTAssertEqual(t.previews?.count, 2)
        XCTAssertEqual(t.previews?[1].label, "")
    }
}
