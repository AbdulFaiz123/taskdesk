import CoreImage.CIFilterBuiltins
import SwiftUI

/// Settings › Devices and places: the person's devices on the server's own Taskdesk network (server/mesh.ts,
/// docs/mesh.md), a one-time code to add one, removing one; and the places where tasks run (read only: adding an SSH
/// place, removing one and the default stay on the web, where the SSH address and keys are set up).
/// Like the web's Settings › Taskdesk network: a computer's code is text to paste into the desktop app, a phone's is a
/// QR code the other phone's app scans. Only the person makes a code (the phone is theirs; agents get 403 in mesh.ts).
struct DevicesView: View {
    @EnvironmentObject var store: Store
    @State private var mesh: MeshPage?
    @State private var places: [PlaceItem]?
    @State private var join: (kind: String, code: String, expires: Date?)?
    @State private var removing: MeshDevice?
    @State private var error: String?
    @State private var busy = false
    @State private var copied = false
    private let timer = Timer.publish(every: 4, on: .main, in: .common).autoconnect()

    var body: some View {
        List {
            if let error { Section { Text(error).foregroundStyle(.red).font(.subheadline) } }
            if let join { joinSection(join) }
            devicesSection
            placesSection
        }
        .navigationTitle("Devices and places")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        // A new device shows up here once it joined.
        .onReceive(timer) { _ in if join != nil { Task { await loadMesh() } } }
        .confirmationDialog(removing.map { "Remove \($0.name)?" } ?? "", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible, presenting: removing) { d in
            Button("Remove", role: .destructive) { Task { await remove(d) } }
        } message: { _ in
            Text("It can no longer reach this server until you add it again.")
        }
    }

    @ViewBuilder private var devicesSection: some View {
        Section {
            if let m = mesh {
                if !m.on {
                    Text("The Taskdesk network is off on this server. Devices reach it through Tailscale.").foregroundStyle(.secondary).font(.subheadline)
                } else {
                    if m.devices.isEmpty { Text("No device yet. Add your computer or a phone.").foregroundStyle(.secondary) }
                    ForEach(m.devices) { d in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(d.name)
                                if let ip = d.ip { Text(ip).font(.caption.monospaced()).foregroundStyle(.secondary) }
                            }
                            Spacer()
                            Text(state(d)).font(.caption).foregroundStyle(d.online ? Color.green : .secondary)
                        }
                        .swipeActions { Button("Remove", role: .destructive) { removing = d } }
                        .contextMenu { Button("Remove", systemImage: "trash", role: .destructive) { removing = d } }
                    }
                    Button { Task { await add("desktop") } } label: { Label("Add a computer", systemImage: "laptopcomputer") }.disabled(busy)
                    Button { Task { await add("phone") } } label: { Label("Add a phone", systemImage: "iphone") }.disabled(busy)
                }
            } else {
                ProgressView()
            }
        } header: { Text("My devices") } footer: {
            if mesh?.on == true { HelpText("Your devices on this server's own network. Each one reaches only this server, never another person's devices. Swipe left to remove one.") }
        }
    }

    @ViewBuilder private var placesSection: some View {
        Section {
            if let list = places {
                ForEach(list.filter { !$0.isAuto }) { p in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(p.name)
                                if p.default { Text("Default").font(.caption2.weight(.semibold)).foregroundStyle(.secondary) }
                            }
                            let sub = p.subtitle
                            if !sub.isEmpty { Text(sub).font(.caption).foregroundStyle(p.status?.ok == false ? Color.red : .secondary) }
                        }
                        Spacer()
                        if let n = p.tasks, n > 0 { Text(n == 1 ? "1 task" : "\(n) tasks").font(.caption).foregroundStyle(.secondary) }
                    }
                }
                if list.contains(where: { $0.isAuto && $0.default }) { LabeledContent("New tasks", value: "Auto") }
            } else {
                ProgressView()
            }
        } header: { Text("Places") } footer: {
            HelpText("Where agents run. Add another machine over SSH, remove one or change the default in Settings › Places on the web.")
        }
    }

    private func joinSection(_ j: (kind: String, code: String, expires: Date?)) -> some View {
        Section {
            if j.kind == "phone" {
                if let img = qr(j.code) {
                    Image(uiImage: img).interpolation(.none).resizable().scaledToFit().frame(maxWidth: 240).frame(maxWidth: .infinity)
                }
            } else {
                Text(j.code).font(.caption.monospaced()).textSelection(.enabled).lineLimit(4)
                Button(copied ? "Copied" : "Copy the code", systemImage: copied ? "checkmark" : "doc.on.doc") {
                    UIPasteboard.general.setItems([[UIPasteboard.typeAutomatic: j.code]], options: [.expirationDate: j.expires ?? Date().addingTimeInterval(1800), .localOnly: false])
                    copied = true
                }
                ShareLink(item: j.code) { Label("Send it to the computer", systemImage: "square.and.arrow.up") }
            }
            Button("Done", role: .cancel) { join = nil; copied = false }
        } header: {
            Text(j.kind == "phone" ? "Scan it with the other phone's Taskdesk app" : "Paste it into the desktop app on the computer")
        } footer: {
            HelpText("Valid once\(j.expires.map { ", until \($0.formatted(date: .omitted, time: .shortened))" } ?? ""). Keep it private: whoever uses it acts as you."
                + (j.kind == "phone" ? "" : " On the computer: the desktop app's start page, or its menu File › Change Server…"))
        }
    }

    private func state(_ d: MeshDevice) -> String {
        if d.online { return "Online" }
        if let s = d.lastSeen, let at = ISO8601DateFormatter().date(from: s) ?? { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f.date(from: s) }() {
            return "Seen \(at.formatted(.relative(presentation: .named)))"
        }
        return "Offline"
    }

    private func qr(_ text: String) -> UIImage? {
        let f = CIFilter.qrCodeGenerator()
        f.message = Data(text.utf8)
        f.correctionLevel = "M"
        guard let out = f.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)), let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: cg)
    }

    private func load() async {
        async let a: Void = loadMesh()
        async let b: Void = loadPlaces()
        _ = await (a, b)
    }

    private func loadMesh() async {
        guard let api = store.api else { return }
        do { mesh = try await api.mesh(); error = nil } catch { self.error = error.localizedDescription }
    }

    private func loadPlaces() async {
        guard let api = store.api else { return }
        if let p = try? await api.places() { places = p }
    }

    private func add(_ kind: String) async {
        guard let api = store.api else { return }
        busy = true
        defer { busy = false }
        do {
            let r = try await api.meshJoin(kind)
            let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            join = (kind, r.code, f.date(from: r.expires) ?? ISO8601DateFormatter().date(from: r.expires))
            copied = false
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    private func remove(_ d: MeshDevice) async {
        guard let api = store.api else { return }
        do {
            try await api.meshRemove(d.id)
            mesh?.devices.removeAll { $0.id == d.id }
            await loadMesh()
        } catch { self.error = error.localizedDescription }
        removing = nil
    }
}
