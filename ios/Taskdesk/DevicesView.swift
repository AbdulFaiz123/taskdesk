import CoreImage.CIFilterBuiltins
import SwiftUI

/// Settings › Places, as the web's Settings › Places: the places where tasks run (an admin adds an SSH place, removes
/// one and picks the default, as on the web), and the person's devices on the server's own Taskdesk network
/// (server/mesh.ts, docs/mesh.md): a one-time code to add one, removing one. Android's DevicesScreen is the same page.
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
    @State private var addingPlace = false
    @State private var placeName = ""
    @State private var placeSSH = ""
    @State private var removingPlace: PlaceItem?
    @State private var checking = false
    private var admin: Bool { !store.multiplayer || store.me?.admin == true }
    private let timer = Timer.publish(every: 4, on: .main, in: .common).autoconnect()

    var body: some View {
        List {
            if let error { Section { Text(error).foregroundStyle(.red).font(.subheadline) } }
            if let join { joinSection(join) }
            placesSection
            devicesSection
        }
        .navigationTitle("Places")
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
        .confirmationDialog(removingPlace.map { "Remove \($0.name)?" } ?? "", isPresented: Binding(get: { removingPlace != nil }, set: { if !$0 { removingPlace = nil } }), titleVisibility: .visible, presenting: removingPlace) { p in
            Button("Remove", role: .destructive) { Task { await removePlace(p) } }
        } message: { _ in
            Text("New tasks no longer run there. Add it again any time.")
        }
        .sheet(isPresented: $addingPlace) { addPlaceSheet }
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
        } header: { Text("Taskdesk network · my devices") } footer: {
            if mesh?.on == true { Text("Your devices on this server's own network. Each one reaches only this server, never another person's devices. Swipe left to remove one.") }
        }
    }

    @ViewBuilder private var placesSection: some View {
        Section {
            if let list = places {
                ForEach(list) { p in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(p.name)
                                if p.default { Text("New tasks").font(.caption2.weight(.semibold)).foregroundStyle(.secondary) }
                            }
                            let sub = [p.subtitle, p.ssh.map { "ssh \($0)" } ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
                            if !sub.isEmpty { Text(sub).font(.caption).foregroundStyle(p.status?.ok == false ? Color.red : .secondary) }
                        }
                        Spacer()
                        if let n = p.tasks, n > 0 { Text(n == 1 ? "1 task" : "\(n) tasks").font(.caption).foregroundStyle(.secondary) }
                    }
                    .swipeActions {
                        if canRemove(p) { Button("Remove", role: .destructive) { removingPlace = p } }
                        if canDefault(p) { Button("Default") { Task { await makeDefault(p) } }.tint(Palette.live) }
                    }
                    .contextMenu {
                        if canDefault(p) { Button("Default for new tasks", systemImage: "star") { Task { await makeDefault(p) } } }
                        if canRemove(p) { Button("Remove", systemImage: "trash", role: .destructive) { removingPlace = p } }
                    }
                }
                if admin {
                    Button { placeName = ""; placeSSH = ""; addingPlace = true } label: { Label("Add a machine over SSH", systemImage: "plus") }
                }
                Button { Task { await checkPlaces() } } label: {
                    HStack { Label("Check again", systemImage: "arrow.clockwise"); Spacer(); if checking { ProgressView() } }
                }.disabled(checking)
            } else {
                ProgressView()
            }
        } header: { Text("Places") } footer: {
            Text("Where agents run. " + (admin
                ? "Swipe left on a place to make it the default for new tasks, or to remove a machine no task runs on."
                : "An admin of the server adds machines and picks the default."))
        }
    }

    private func canDefault(_ p: PlaceItem) -> Bool { admin && !p.default && p.mac != true }
    private func canRemove(_ p: PlaceItem) -> Bool { admin && p.ssh != nil && (p.tasks ?? 0) == 0 }

    private var addPlaceSheet: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Name", text: $placeName, prompt: Text("Agent host")).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("SSH host", text: $placeSSH, prompt: Text("my-server or user@host")).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                } footer: {
                    Text("A machine the server reaches with SSH (key login, an alias from its ~/.ssh/config or user@host), with Claude Code installed and signed in. Taskdesk checks it right away.")
                }
                if let error { Section { Text(error).foregroundStyle(.red).font(.subheadline) } }
            }
            .navigationTitle("Add a place")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { addingPlace = false } }
                ToolbarItem(placement: .confirmationAction) {
                    if busy { ProgressView() } else {
                        Button("Add and check") { Task { await addPlace() } }
                            .disabled(placeName.trimmingCharacters(in: .whitespaces).isEmpty || placeSSH.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
        }
        .presentationDetents([.medium])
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
            Text("Valid once\(j.expires.map { ", until \($0.formatted(date: .omitted, time: .shortened))" } ?? ""). Keep it private: whoever uses it acts as you."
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

    private func checkPlaces() async {
        guard let api = store.api else { return }
        checking = true
        defer { checking = false }
        if let p = try? await api.places(fresh: true) { places = p }
    }

    private func addPlace() async {
        guard let api = store.api else { return }
        busy = true
        defer { busy = false }
        do {
            let p = try await api.addPlace(name: placeName.trimmingCharacters(in: .whitespaces), ssh: placeSSH.trimmingCharacters(in: .whitespaces))
            addingPlace = false
            await loadPlaces()
            error = p.status?.ok == false ? "\(p.name): \(p.status?.error ?? "not reachable")" : nil
        } catch { self.error = error.localizedDescription }
    }

    private func removePlace(_ p: PlaceItem) async {
        guard let api = store.api else { return }
        do {
            try await api.removePlace(p.id)
            places?.removeAll { $0.id == p.id }
            error = nil
        } catch { self.error = error.localizedDescription }
        removingPlace = nil
        await loadPlaces()
    }

    private func makeDefault(_ p: PlaceItem) async {
        guard let api = store.api else { return }
        do {
            try await api.defaultPlace(p.id)
            error = nil
        } catch { self.error = error.localizedDescription }
        await loadPlaces()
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
