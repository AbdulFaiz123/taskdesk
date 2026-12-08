import XCTest
@testable import Taskdesk

/// The step list: every case of web/plan.cases.json, the same cases web/plan.test.ts and Android's PlanRulesTest run.
final class PlanTests: XCTestCase {
    struct Cases: Decodable { var cases: [Case] }
    struct Case: Decodable {
        var name: String
        var events: [PlanEvent]
        var plan: [Item]?
        var show: Bool
        var head: Head?
        struct Item: Decodable { var id: String; var content: String; var status: String; var text: String }
        struct Head: Decodable { var done: Int; var of: Int; var index: Int }
    }

    func testCases() throws {
        let url = try XCTUnwrap(Bundle(for: PlanTests.self).url(forResource: "plan.cases", withExtension: "json"))
        let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)).cases
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for c in cases {
            let plan = Plan.of(c.events)
            XCTAssertEqual(plan?.map { "\($0.id)|\($0.content)|\($0.status.rawValue)|\($0.text)" },
                           c.plan?.map { "\($0.id)|\($0.content)|\($0.status)|\($0.text)" }, c.name)
            XCTAssertEqual(Plan.shows(plan), c.show, c.name)
            let h = plan.map(Plan.head)
            XCTAssertEqual(h.map { "\($0.done)/\($0.of)/\($0.index)" }, c.head.map { "\($0.done)/\($0.of)/\($0.index)" }, c.name)
        }
    }

    /// Chat events as the phone decodes them: a step-list tool's `args` and `result` come through.
    func testChatEventsDecode() throws {
        let json = #"[{"id":"a","at":1,"kind":"tool","name":"TaskCreate","summary":"","args":"{\"subject\":\"A\"}","result":"Task #1 created"},{"id":"b","at":2,"kind":"tool","name":"TaskCreate","summary":"","args":"{\"subject\":\"B\",\"activeForm\":\"Doing B\"}","result":"Task #2 created"},{"id":"c","at":3,"kind":"tool","name":"TaskUpdate","summary":"","args":"{\"taskId\":\"2\",\"status\":\"in_progress\"}"}]"#
        let events = try JSONDecoder().decode([ChatEvent].self, from: Data(json.utf8))
        let plan = try XCTUnwrap(Plan.of(events))
        XCTAssertEqual(plan.map(\.text), ["Doing B", "A"]) // work order: the step taken up first
        XCTAssertEqual(Plan.head(plan).index, 0)
    }
}
