import SwiftUI

/// The look of the Mac app (web/styles.css): warm neutrals, black primary, green only for live, red only for errors.
enum Palette {
    static let bg = Color(hex: 0xFAFAF8, dark: 0x1A1816)
    static let surface = Color(hex: 0xFFFFFF, dark: 0x23201D)
    static let surfaceHover = Color(hex: 0xF3F2EE, dark: 0x2A2723)
    static let surfaceStrong = Color(hex: 0xEBE9E3, dark: 0x322E2A)
    static let line = Color(hex: 0xE7E4DE, dark: 0x2F2B27)
    static let ink = Color(hex: 0x1C1917, dark: 0xECE9E4)
    static let onInk = Color(hex: 0xFAFAF8, dark: 0x141210)
    static let inkMuted = Color(hex: 0x645D57, dark: 0xA39B93)
    /// Small text too: at least 4.4:1 on every surface in both modes.
    static let inkFaint = Color(hex: 0x726A63, dark: 0x948C84)
    static let bubble = Color(hex: 0xEFEDE8, dark: 0x2C2925)
    static let live = Color(hex: 0x15803D, dark: 0x4ADE80)
    static let danger = Color(hex: 0xB42318, dark: 0xF07A6E)
    static let dangerSoft = Color(hex: 0xFDECEA, dark: 0x2D1A17)
    static let info = Color(hex: 0x4A5F7A, dark: 0x9DB0C8)
    /// The person's turn in a task row's status line (web: the sidebar's blue).
    static let turn = Color(hex: 0x2F7CF6, dark: 0x6EA8FF)
    static let infoSoft = Color(hex: 0xEDF0F4, dark: 0x1F2630)
    /// Priority tasks only (the ⚡ in the list, the heads-up banner): amber, readable as small text in both modes.
    static let priority = Color(hex: 0xB45309, dark: 0xFBBF24)
    static let prioritySoft = Color(hex: 0xFEF3C7, dark: 0x2E2412)
    /// Swipe actions: iOS always draws their label white, so these stay dark in both modes (ink is near white in dark).
    static let swipe = Color(hex: 0x1C1917, dark: 0x5A534D)
    static let swipeQuiet = Color(hex: 0x645D57, dark: 0x3F3A35)
}

extension Color {
    init(hex light: UInt32, dark: UInt32) {
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}

extension View {
    /// The raised card of the Mac app: white, 12 pt corners, soft shadow.
    func raisedCard(radius: CGFloat = 12) -> some View {
        background(Palette.surface, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Palette.line.opacity(0.7), lineWidth: 0.5))
            .shadow(color: .black.opacity(0.06), radius: 6, y: 2)
    }
}

/// Small round icon in a card head ("Needs you", "Done").
struct CardHead: View {
    let icon: String
    let title: String
    let strong: Bool

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: icon).font(.system(size: 10, weight: .bold))
                .frame(width: 22, height: 22)
                .background(strong ? Palette.ink : Palette.surfaceStrong, in: Circle())
                .foregroundStyle(strong ? Palette.onInk : Palette.inkMuted)
            Text(title).font(.footnote.weight(.semibold)).foregroundStyle(strong ? Palette.ink : Palette.inkMuted)
            if fold != nil {
                Spacer(minLength: 4)
                DockFoldButton()
            }
        }
    }

    @Environment(\.dockFold) private var fold
}

extension EnvironmentValues {
    /// Set inside the open dock: the card heads show ↓ at the right, which folds the dock to one line.
    @Entry var dockFold: (() -> Void)? = nil
}

/// ↓ at the top right of a card in the open dock: folds it to one line (the folded line has ↑ to open it again).
struct DockFoldButton: View {
    @Environment(\.dockFold) private var fold

    var body: some View {
        if let fold {
            Button(action: fold) {
                Image(systemName: "chevron.down").font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Palette.inkMuted)
                    .frame(width: 30, height: 26)
                    .background(Palette.surfaceStrong, in: Capsule())
                    .contentShape(Rectangle().inset(by: -8))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Fold the card away")
        }
    }
}

/// Several options or next steps at once (as on the Mac): a box next to each option, then "Send N together".
enum Picks {
    /// One answer for several picked options: each option's reply as a list (the same text as combineReplies in web/Chat.tsx).
    static func combine(_ replies: [String]) -> String {
        replies.count == 1 ? replies[0] : "I pick several of the options:\n" + replies.map { "- \($0)" }.joined(separator: "\n")
    }

    static func toggle(_ i: Int, in picked: inout [Int]) {
        if let at = picked.firstIndex(of: i) { picked.remove(at: at) } else { picked = (picked + [i]).sorted() }
    }

    /// Simulator screenshots: `-demoPick "0,2"` ticks these boxes on the open cards (debug builds only).
    static var demo: [Int] {
        #if DEBUG
        return (UserDefaults.standard.string(forKey: "demoPick") ?? "").split(separator: ",").compactMap { Int($0) }
        #else
        return []
        #endif
    }

    /// Simulator check: `-demoSendPicks 1` sends the ticked picks 4 s after an open card appears, once per launch (the
    /// task that opens next must not get them too; debug builds only).
    static func demoSend(_ send: @escaping () -> Void) {
        #if DEBUG
        guard UserDefaults.standard.bool(forKey: "demoSendPicks"), !demoSent else { return }
        demoSent = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 4, execute: send)
        #endif
    }

    #if DEBUG
    private static var demoSent = false
    #endif
}

/// The primary button (instead of `.borderedProminent`, whose label is always white: white on white in dark mode,
/// where the tint `Palette.ink` is near white).
struct InkButtonStyle: ButtonStyle {
    var small = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font((small ? Font.caption : .subheadline).weight(.semibold))
            .padding(.horizontal, small ? 10 : 14).frame(minHeight: small ? 28 : 36)
            .foregroundStyle(Palette.onInk).tint(Palette.onInk)
            .background(Palette.ink, in: RoundedRectangle(cornerRadius: small ? 8 : 10, style: .continuous))
            .opacity(!enabled ? 0.45 : configuration.isPressed ? 0.75 : 1)
            // iPad with a pointer: the button lights up under it, as the system's own buttons do (nothing on a phone).
            .contentShape(.hoverEffect, RoundedRectangle(cornerRadius: small ? 8 : 10, style: .continuous))
            .hoverEffect(.highlight)
    }
}

/// The widest a chat runs (iPad, the chat full width): longer lines get hard to read. Narrower screens use their width.
enum Readable {
    static let width: CGFloat = 820
}

struct PressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(configuration.isPressed ? 0.7 : 1).scaleEffect(configuration.isPressed ? 0.99 : 1)
            // iPad with a pointer: a soft highlight under it.
            .hoverEffect(.highlight)
    }
}

/// Link chips like the Mac app.
/// A card's links. A tap follows Settings › Behavior › Open links (the root's openURL, InAppBrowser.swift).
struct LinkChips: View {
    let links: [LinkItem]
    var body: some View {
        if !links.isEmpty {
            FlowLayout(spacing: 6) {
                ForEach(links, id: \.self) { l in
                    if let u = URL(string: l.url) {
                        Link(destination: u) {
                            HStack(spacing: 5) {
                                Image(systemName: "link").font(.caption2).foregroundStyle(Palette.inkMuted)
                                Text(l.label).font(.footnote).lineLimit(1)
                            }
                            .padding(.horizontal, 10).frame(height: 28)
                            .background(Palette.surfaceHover, in: Capsule())
                            .overlay(Capsule().strokeBorder(Palette.line, lineWidth: 1))
                            .foregroundStyle(Palette.ink)
                        }
                        .contextMenu { LinkMenu(url: u) } // the other way than Settings › Behavior › Open links, or Copy
                    }
                }
            }
        }
    }
}

/// Wraps its children onto new lines.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let rows = arrange(width: proposal.width ?? .infinity, subviews: subviews)
        return CGSize(width: proposal.width ?? rows.map(\.width).max() ?? 0, height: rows.reduce(0) { $0 + $1.height } + spacing * CGFloat(max(rows.count - 1, 0)))
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        var y = bounds.minY
        for row in arrange(width: bounds.width, subviews: subviews) {
            var x = bounds.minX
            for i in row.items {
                let s = subviews[i].sizeThatFits(.unspecified)
                subviews[i].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
                x += s.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row { var items: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0 }

    private func arrange(width: CGFloat, subviews: Subviews) -> [Row] {
        var rows = [Row()]
        for i in subviews.indices {
            let s = subviews[i].sizeThatFits(.unspecified)
            if !rows[rows.count - 1].items.isEmpty && rows[rows.count - 1].width + spacing + s.width > width { rows.append(Row()) }
            var r = rows[rows.count - 1]
            r.width += (r.items.isEmpty ? 0 : spacing) + s.width
            r.height = max(r.height, s.height)
            r.items.append(i)
            rows[rows.count - 1] = r
        }
        return rows
    }
}

extension Color {
    /// A person's color from people.json ("#3b82f6"); nil when it is missing or not a hex color.
    init?(personHex: String?) {
        guard let s = personHex, s.hasPrefix("#"), s.count == 7, let v = UInt32(s.dropFirst(), radix: 16) else { return nil }
        self.init(uiColor: UIColor(hex: v))
    }
}

/// Whose task it is, on a shared server: the initial in the person's color, then the name.
struct OwnerBadge: View {
    let person: PersonItem
    var showName = true

    var body: some View {
        HStack(spacing: 4) {
            Text(person.initial).font(.system(size: 10, weight: .bold))
                .frame(width: 16, height: 16)
                .background(Color(personHex: person.color) ?? Palette.inkMuted, in: Circle())
                .foregroundStyle(.white)
            if showName { Text(person.name).font(.caption.weight(.medium)).foregroundStyle(Palette.inkMuted).lineLimit(1) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(person.name)'s task")
    }
}

/// No connection to the server: what shows is the last copy, and nothing can be sent or changed until it is back.
struct OfflineNote: View {
    var body: some View {
        Label("Offline · view only. Showing the last copy; sending works again when \(Host.name) is reachable.", systemImage: "wifi.slash")
            .font(.footnote).foregroundStyle(Palette.inkMuted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12).padding(.vertical, 8)
            .background(Palette.surfaceStrong, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

/// Help under a settings section (docs/ui.md rule 3): a short text shows whole; a long one shows its first sentence and
/// an ⓘ that opens the rest in a small popover. Markdown in the text still works.
struct HelpText: View {
    let text: String
    @State private var open = false

    init(_ text: String) { self.text = text }

    /// One line on a phone: about 90 characters.
    static let short = 90

    /// The first sentence (up to ". "), or the whole text when it has only one.
    static func lead(_ text: String) -> String {
        guard let r = text.range(of: ". ") else { return text }
        return String(text[..<r.lowerBound]) + "."
    }

    var body: some View {
        if text.count <= Self.short || Self.lead(text) == text {
            Text(.init(text))
        } else {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(.init(Self.lead(text)))
                Button { open = true } label: {
                    Image(systemName: "info.circle").imageScale(.medium)
                }
                .buttonStyle(.borderless)
                .foregroundStyle(Palette.inkMuted)
                .accessibilityLabel("More info")
                .popover(isPresented: $open) {
                    ScrollView {
                        Text(.init(text)).font(.footnote).foregroundStyle(Palette.ink).padding(16).fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(idealWidth: 320, maxHeight: 360)
                    .presentationCompactAdaptation(.popover)
                }
            }
        }
    }
}
