import XCTest
@testable import Taskdesk

/// The Issues tab's lanes follow the web board (web/issues.ts laneOf, dropInto; web/Issues.tsx the lane order).
final class IssueRulesTests: XCTestCase {
    private func issue(_ id: String, _ status: String, _ assignee: String?, order: Double = 0, at: Double = 0, due: String? = nil, doneAt: Double? = nil) -> Issue {
        Issue(id: id, key: id.uppercased(), text: id, status: status, priority: 0, labels: [], assignee: assignee, creator: "me", due: due, order: order, doneAt: doneAt, at: at, updatedAt: at)
    }

    func testLaneOf() {
        XCTAssertEqual(IssueRules.lane(issue("a", "done", "me")), .done)
        XCTAssertEqual(IssueRules.lane(issue("b", "canceled", nil)), .done)
        XCTAssertEqual(IssueRules.lane(issue("c", "progress", "agent")), .agents)
        XCTAssertEqual(IssueRules.lane(issue("d", "todo", nil)), .backlog)
        XCTAssertEqual(IssueRules.lane(issue("e", "backlog", "me")), .people)
        XCTAssertEqual(IssueRules.lane(issue("f", "review", "bob")), .people)
    }

    func testOrderInLanes() {
        let all = [issue("p1", "todo", "me", order: -1, at: 5), issue("p2", "todo", "me", due: "2026-12-09"), issue("p3", "todo", "me", due: "2026-12-08"),
                   issue("b1", "backlog", nil, order: -2, at: 1), issue("b2", "backlog", nil, order: -2, at: 9), issue("b3", "backlog", nil, order: 0, at: 99),
                   issue("d1", "done", "me", at: 1, doneAt: 10), issue("d2", "done", "me", at: 1, doneAt: 20)]
        XCTAssertEqual(IssueRules.inLane(.people, all).map(\.id), ["p3", "p2", "p1"])
        XCTAssertEqual(IssueRules.inLane(.backlog, all).map(\.id), ["b2", "b1", "b3"])
        XCTAssertEqual(IssueRules.inLane(.done, all).map(\.id), ["d2", "d1"])
    }

    func testRecentDone() {
        let now = 100 * 86_400_000.0
        XCTAssertTrue(IssueRules.recentDone(issue("a", "done", nil, doneAt: now - 13 * 86_400_000), now: now))
        XCTAssertFalse(IssueRules.recentDone(issue("b", "done", nil, doneAt: now - 15 * 86_400_000), now: now))
    }

    func testMoveIntoYourLane() {
        let f = IssueRules.moveInto(.people, issue("a", "backlog", nil), me: "me")
        XCTAssertEqual(f["status"] as? String, "todo")
        XCTAssertEqual(f["assignee"] as? String, "me")
        let g = IssueRules.moveInto(.people, issue("b", "review", "bob"), me: "me")
        XCTAssertEqual(g["status"] as? String, "review")
        XCTAssertEqual(g["assignee"] as? String, "bob")
        XCTAssertTrue(IssueRules.moveInto(.backlog, issue("c", "todo", "me"), me: "me")["assignee"] is NSNull)
    }
}
