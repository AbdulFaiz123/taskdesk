import XCTest
@testable import Taskdesk

/// The demo (Demo.swift): every answer decodes as the app's models, and a reply comes back as a done card.
final class DemoTests: XCTestCase {
    override func setUp() { Demo.reset() }

    private func get(_ path: String) throws -> Data { try Demo.handle(path: path, method: "GET", body: nil) }
    private func post(_ path: String, _ body: [String: Any]) throws {
        _ = try Demo.handle(path: path, method: "POST", body: try JSONSerialization.data(withJSONObject: body))
    }

    func testAnswersDecode() throws {
        let tasks = try JSONDecoder().decode([TaskItem].self, from: get("/api/tasks"))
        XCTAssertGreaterThanOrEqual(tasks.count, 8)
        for t in tasks { _ = try JSONDecoder().decode([ChatEvent].self, from: get("/api/tasks/\(t.id)/events")) }
        let me = try JSONDecoder().decode(Me.self, from: get("/api/me"))
        XCTAssertEqual(me.caps?.vault, false)
        _ = try JSONDecoder().decode(TodosPage.self, from: get("/api/todos"))
        _ = try JSONDecoder().decode([Folder].self, from: get("/api/folders"))
        _ = try JSONDecoder().decode([PlaceItem].self, from: get("/api/places"))
        _ = try JSONDecoder().decode(UsageSummary.self, from: get("/api/usage?days=7"))
        _ = try JSONDecoder().decode([AccountUsage].self, from: get("/api/accounts"))
        XCTAssertThrowsError(try get("/api/vault/requests"))
    }

    func testReplyWorksThenNewTask() throws {
        try post("/api/tasks/t1/reply", ["text": "EU", "askId": "a3", "mode": "continue"])
        let t = try JSONDecoder().decode([TaskItem].self, from: get("/api/tasks")).first { $0.id == "t1" }
        XCTAssertEqual(t?.busy, true)
        let events = try JSONDecoder().decode([ChatEvent].self, from: get("/api/tasks/t1/events"))
        XCTAssertEqual(events.first { $0.id == "a3" }?.answered, true)
        XCTAssertEqual(events.last?.text, "EU")

        let made = try JSONDecoder().decode(TaskItem.self, from: Demo.handle(path: "/api/tasks", method: "POST",
            body: JSONSerialization.data(withJSONObject: ["prompt": "Write the changelog", "cwd": "/home/alice/Source/docs"])))
        XCTAssertEqual(made.title, "Write the changelog")
        try post("/api/tasks/\(made.id)/archive", [:])
        let all = try JSONDecoder().decode([TaskItem].self, from: get("/api/tasks"))
        XCTAssertEqual(all.first { $0.id == made.id }?.status, "archived")
    }

    func testRequestsToTheDemoHostStayInTheApp() async throws {
        let c = URLSessionConfiguration.ephemeral
        c.protocolClasses = [DemoURLProtocol.self]
        let (data, resp) = try await URLSession(configuration: c).data(for: API(pairing: Demo.pairing).request("/api/tasks")!)
        XCTAssertEqual((resp as? HTTPURLResponse)?.statusCode, 200)
        XCTAssertFalse(try JSONDecoder().decode([TaskItem].self, from: data).isEmpty)
        XCTAssertTrue(Demo.pairing.isDemo)
    }
}
