import XCTest
@testable import Taskdesk

/// The phone reports the person's time zone for scheduled jobs like the web app (#1200); Android's
/// SettingsRulesTest.zoneToReport checks the same rule.
final class TimeZoneReportTests: XCTestCase {
    func testFirstZoneIsSent() {
        XCTAssertEqual(Store.zoneToReport("Europe/Berlin", sent: nil), "Europe/Berlin")
    }

    func testSameZoneIsNotSentAgain() {
        XCTAssertNil(Store.zoneToReport("Europe/Berlin", sent: "Europe/Berlin"))
    }

    func testChangedZoneIsSent() {
        XCTAssertEqual(Store.zoneToReport("Asia/Kolkata", sent: "Europe/Berlin"), "Asia/Kolkata")
    }

    func testNoZoneIsNotSent() {
        XCTAssertNil(Store.zoneToReport("", sent: nil))
        XCTAssertNil(Store.zoneToReport("  ", sent: "Europe/Berlin"))
    }
}
