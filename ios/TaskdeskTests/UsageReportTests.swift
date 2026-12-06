import XCTest
@testable import Taskdesk

/// The phone's Usage page (UsageReport.swift): it reads GET /api/usage and says the same as web/Usage.tsx.
final class UsageReportTests: XCTestCase {
    private func summary(_ extra: String = "") -> UsageSummary {
        let json = """
        {"from":0,"to":1,"days":7,"scope":"all","total":{"cost":200,"paid":50,"perUse":10,"subscriptions":40,"calls":1234,"tokens":9},
         "fees":[{"id":"a1","vendor":"claude","label":"Alice","plan":null,"planName":null,"source":null,"monthly":null,"inPeriod":0},
                 {"id":"openai:bob","vendor":"openai","label":"Bob · Codex","plan":"plus","planName":"Plus","source":"api","monthly":20,"inPeriod":4.6}],
         "feesEditable":true,
         "plans":{"claude":{"list":[],"fetched":null,"error":null,"source":"claude.com/pricing"},"openai":{"list":[],"fetched":1,"error":null,"source":"openai.com"},"google":{"list":[],"fetched":null,"error":"no page","source":"one.google.com"}},
         "paid":[],"prices":{"fetched":0,"source":"built-in"},
         "people":[{"id":"alice","label":"Alice","cost":150,"share":0.75,"calls":10}],
         "kinds":[],"categories":[],"models":[],
         "daily":[{"day":"2026-12-01","cost":20,"paid":5,"byPerson":{"alice":20}}],
         "top":[{"id":"t1","title":"Build","person":"alice","category":"coding","cost":80,"calls":40,"kinds":{},"model":"opus","avgContext":120000,"cacheHit":0.9,"why":"Opus"}],
         "stats":{"cacheHit":0.9,"over400k":0.1,"over400kCalls":0.05,"opusShare":0.8,"avgContext":150000,
                  "contexts":[{"label":"<50k","calls":0,"cost":0,"perCall":0},{"label":"50–100k","calls":4,"cost":20,"perCall":5}],
                  "parts":{"input":10,"output":30,"cacheRead":120,"cacheWrite":40},"night":0.2},
         "change":null,"unsorted":0,"classifying":false\(extra)}
        """
        return try! JSONDecoder().decode(UsageSummary.self, from: Data(json.utf8))
    }

    func testMoneyLikeTheWeb() {
        XCTAssertEqual(UsageReport.money(1234.4), "$1,234")
        XCTAssertEqual(UsageReport.money(42.4), "$42")
        XCTAssertEqual(UsageReport.money(4.5), "$4.50")
        XCTAssertEqual(UsageReport.pct(0.256), "26 %")
        XCTAssertEqual(UsageReport.kTok(150_400), "150k")
    }

    func testDecodesTheServerSummary() {
        let s = summary()
        XCTAssertEqual(s.total.paid, 50)
        XCTAssertEqual(s.fees?.count, 2)
        XCTAssertEqual(s.top.first?.title, "Build")
    }

    func testCostPartsAddUpInReaderOrder() {
        let parts = UsageReport.costParts(summary())
        XCTAssertEqual(parts.map(\.id), ["cacheRead", "cacheWrite", "output", "input"])
        XCTAssertEqual(parts.reduce(0) { $0 + $1.cost }, 200)
        XCTAssertEqual(parts[0].share, 0.6, accuracy: 0.0001)
    }

    func testContextRowsSkipEmptySizes() {
        XCTAssertEqual(UsageReport.contextRows(summary()).map(\.id), ["50–100k"])
    }

    func testNotesNameBrokenSourcesAndUnknownPlans() {
        let s = summary()
        XCTAssertEqual(UsageReport.paidNote(s), "actually paid · some plans unknown")
        let notes = UsageReport.subscriptionNotes(s)
        XCTAssertTrue(notes.contains("Pick it in Settings › Usage on the web"))
        XCTAssertFalse(notes.contains("one.google.com"), "a vendor no row uses is not named")
        XCTAssertFalse(notes.contains("a month in total"))
    }
}
