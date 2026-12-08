import XCTest
@testable import Taskdesk

/// The share target's text and file names (ShareInbox.swift), and the Later menu's Monday 9:00 (RemindTime).
final class ShareTargetTests: XCTestCase {
    func testTextJoinsPartsWithoutRepeats() {
        XCTAssertEqual(ShareInbox.text(["  Hello  ", "", "https://example.com/a"]), "Hello\nhttps://example.com/a")
        // Safari: the page's link, and text that already holds it.
        XCTAssertEqual(ShareInbox.text(["https://example.com/a", "Read this https://example.com/a"]), "Read this https://example.com/a")
        XCTAssertEqual(ShareInbox.text(["Read this https://example.com/a", "https://example.com/a"]), "Read this https://example.com/a")
        XCTAssertEqual(ShareInbox.text([]), "")
    }

    func testUniqueNames() {
        XCTAssertEqual(ShareInbox.unique("photo.jpg", in: []), "photo.jpg")
        XCTAssertEqual(ShareInbox.unique("photo.jpg", in: ["photo.jpg"]), "photo-2.jpg")
        XCTAssertEqual(ShareInbox.unique("photo.jpg", in: ["photo.jpg", "photo-2.jpg"]), "photo-3.jpg")
        XCTAssertEqual(ShareInbox.unique("notes", in: ["notes"]), "notes-2")
        XCTAssertEqual(ShareInbox.unique("", in: []), "file")
        XCTAssertEqual(ShareInbox.unique("a/b.txt", in: []), "a-b.txt")
    }

    /// Next Monday 9:00, as Android's RemindTimes: a Monday's own preset is the Monday a week on.
    func testNextMonday() {
        let cal = Calendar.current
        func at(_ y: Int, _ m: Int, _ d: Int, _ h: Int) -> Date { cal.date(from: DateComponents(year: y, month: m, day: d, hour: h))! }
        let fromWednesday = Date(timeIntervalSince1970: RemindTime.nextMonday(at(2026, 12, 9, 15)) / 1000)
        XCTAssertEqual(fromWednesday, at(2026, 12, 14, 9))
        let fromMonday = Date(timeIntervalSince1970: RemindTime.nextMonday(at(2026, 12, 7, 8)) / 1000)
        XCTAssertEqual(fromMonday, at(2026, 12, 14, 9))
    }
}
