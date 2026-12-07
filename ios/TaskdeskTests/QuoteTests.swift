import XCTest
@testable import Taskdesk

/// Reply quotes: every case of web/quote.cases.json, the same cases web/quote.test.ts and the Android app's QuoteTest run.
final class QuoteTests: XCTestCase {
    struct Cases: Decodable { var split: [Split]; var excerpt: [Excerpt] }
    struct Split: Decodable { var name: String; var text: String; var quote: Q?; var body: String }
    struct Q: Decodable { var who: String; var excerpt: String }
    struct Excerpt: Decodable { var name: String; var text: String; var excerpt: String }

    private func cases() throws -> Cases {
        let url = try XCTUnwrap(Bundle(for: QuoteTests.self).url(forResource: "quote.cases", withExtension: "json"))
        return try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url))
    }

    func testSplitCases() throws {
        let list = try cases().split
        XCTAssertGreaterThanOrEqual(list.count, 5)
        for c in list {
            let r = Quote.split(c.text)
            XCTAssertEqual(r.quote, c.quote.map { Quote.Of(who: $0.who, excerpt: $0.excerpt) }, c.name)
            XCTAssertEqual(r.body, c.body, c.name)
        }
    }

    func testExcerptCases() throws {
        let list = try cases().excerpt
        XCTAssertGreaterThanOrEqual(list.count, 5)
        for c in list { XCTAssertEqual(Quote.excerptOf(c.text), c.excerpt, c.name) }
    }

    func testWhoTheBlockNames() {
        XCTAssertEqual(Quote.whoLabel("the agent's message"), "Agent")
        XCTAssertEqual(Quote.whoLabel("my message"), "You")
        XCTAssertEqual(Quote.whoLabel("Alice's message"), "Alice")
    }
}
