import Foundation

/// Reply quotes (web/quote.ts): a message that answers an earlier one starts with
///
///     [Replying to the agent's message]
///     > first line of that message
///
///     The person's own text
///
/// The chat shows the quote as a block above the text. Pure; QuoteTests runs every case of web/quote.cases.json, the
/// same cases the web and the Android app run: change them together.
enum Quote {
    /// `who`: "the agent's message", "my message", "Alice's message"; `excerpt`: the quoted lines.
    struct Of: Equatable { var who: String; var excerpt: String }

    static let lines = 4
    static let chars = 280
    private static let attached = "Attached files (open them with the Read tool):"
    // swiftlint:disable:next force_try
    private static let head = try! NSRegularExpression(pattern: "^\\[Replying to ([^\\]\\n]{1,80})\\]\\n((?:>[^\\n]*(?:\\n|\\z))+)\\n?")

    /// A message's quote and the rest of its text; `quote` is nil when it answers no earlier message.
    static func split(_ text: String) -> (quote: Of?, body: String) {
        let ns = text as NSString
        guard let m = head.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)), m.range.location == 0 else { return (nil, text) }
        let who = ns.substring(with: m.range(at: 1))
        var quoted = ns.substring(with: m.range(at: 2))
        if quoted.hasSuffix("\n") { quoted.removeLast() }
        let excerpt = quoted.components(separatedBy: "\n").map { line -> String in
            var l = Substring(line)
            if l.hasPrefix(">") { l = l.dropFirst() }
            if l.hasPrefix(" ") { l = l.dropFirst() }
            return String(l)
        }.joined(separator: "\n")
        return (Of(who: who, excerpt: excerpt), ns.substring(from: m.range.location + m.range.length))
    }

    /// The quote block's head (the web's `QuoteBlock`): "Agent", "You" or the person's name.
    static func whoLabel(_ who: String) -> String {
        switch who {
        case "the agent's message": return "Agent"
        case "my message": return "You"
        default: return who.hasSuffix("'s message") ? String(who.dropLast("'s message".count)) : who
        }
    }

    /// The text without the attached files' list (its header and "- path" lines); a voice message's transcript comes after it.
    private static func withoutFiles(_ text: String) -> String {
        guard let r = text.range(of: attached) else { return text }
        let rest = text[r.upperBound...].components(separatedBy: "\n")
        var n = 1
        while n < rest.count && rest[n].hasPrefix("- ") { n += 1 }
        return String(text[..<r.lowerBound]) + rest.dropFirst(n).joined(separator: "\n")
    }

    /// The short quote of a message's text: its first lines, without code fences, the file list or an older quote.
    static func excerptOf(_ text: String) -> String {
        let body = split(withoutFiles(text)).body.trimmingCharacters(in: .whitespacesAndNewlines)
        let list = body.components(separatedBy: "\n")
            .map { $0.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty && !$0.hasPrefix("```") }
        var out = list.prefix(lines).joined(separator: "\n")
        var cut = list.count > lines
        if out.count > chars {
            out = String(out.prefix(chars)).replacingOccurrences(of: "\\s+\\S*\\z", with: "", options: .regularExpression)
            cut = true
        }
        if cut {
            while out.last?.isWhitespace == true { out.removeLast() }
            return out + " …"
        }
        return out
    }
}
