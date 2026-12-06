import SwiftUI

@main
struct TaskdeskApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var store = Store()
    @Environment(\.scenePhase) private var phase
    @State private var offer: Pairing?

    init() {
        KeychainNames.migrate()  // before anything reads a key: older builds named the items differently
        #if DEBUG
        // Simulator walkthroughs: `-demoPair taskdesk://pair?…` pairs without the alert (debug builds only).
        if let s = UserDefaults.standard.string(forKey: "demoPair"), let url = URL(string: s), let p = Pairing.from(url: url) { p.save() }
        #endif
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if store.pairing == nil { PairView() } else { TaskListView() }
            }
            .environmentObject(store)
            .tint(Palette.ink)
            // Every link (cards, messages): Safari, or Safari's in-app view when Settings › Behavior says so.
            .environment(\.openURL, OpenURLAction { LinkOpening.handle($0) })
            .onOpenURL { url in
                offer = Pairing.from(url: url)
            }
            .alert("Pair with this Taskdesk?", isPresented: Binding(get: { offer != nil }, set: { if !$0 { offer = nil } }), presenting: offer) { p in
                Button("Pair") { store.pair(p) }
                Button("Cancel", role: .cancel) {}
            } message: { p in
                Text("Taskdesk at \(p.host):\(p.port). Pair only with your own Taskdesk or your team's server.")
            }
            .onChange(of: phase, initial: true) { _, p in
                if p == .active {
                    store.start()
                    if store.pairing != nil {
                        Task { await Push.shared.checkVault() }
                        ApprovalCenter.shared.start()
                    }
                    LiveText.removeOldModel()
                    #if DEBUG
                    Dictation.runDemoIfRequested()
                    #endif
                } else {
                    store.stop()
                    ApprovalCenter.shared.stop()
                }
            }
        }
    }
}

/// First start: pair with Taskdesk (a Mac or a shared server). `pnpm mobile:pair` there shows a QR code that opens taskdesk://pair?…
struct PairView: View {
    @EnvironmentObject var store: Store
    @State private var host = ""
    @State private var port = "5272"
    @State private var token = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("Run **pnpm mobile:pair** where Taskdesk runs (your computer, or your own name on a shared server) and scan the QR code with the camera. Or enter the values here.")
                        .font(.callout)
                }
                Section("Taskdesk (Tailscale)") {
                    TextField("Address, e.g. 100.64.0.1", text: $host).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("Port", text: $port).keyboardType(.numberPad)
                    SecureField("Token", text: $token).textInputAutocapitalization(.never).autocorrectionDisabled()
                }
                Button("Pair") {
                    store.pair(Pairing(host: host.trimmingCharacters(in: .whitespaces), port: Int(port) ?? 5272, token: token.trimmingCharacters(in: .whitespaces)))
                }
                .disabled(!Pairing.isTailnet(host.trimmingCharacters(in: .whitespaces)) || token.count < 32)
            }
            .navigationTitle("Taskdesk")
        }
    }
}
