import Foundation
import Security
import TaskdeskNet

/// A server on the Taskdesk network (docs/mesh.md): its control URL (the server's own Headscale) and its name and
/// phone port on the network ("taskdesk:5272"). Pairing with a `taskdesk://join?…` code sets it.
struct MeshServer: Equatable, Codable {
    var control: String
    var target: String

    /// The control URL as server/mesh.ts writes it: https, a host name, an optional port, no path.
    static func validControl(_ s: String) -> Bool {
        s.range(of: #"^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$"#, options: .regularExpression) != nil
    }

    /// "name:port" with a plain host name (the server's name on the network).
    static func validTarget(_ s: String) -> Bool {
        s.range(of: #"^[A-Za-z0-9.-]+:[0-9]{1,5}$"#, options: .regularExpression) != nil
    }

    var targetHost: String { String(target.split(separator: ":").first ?? "") }
    var targetPort: Int { Int(target.split(separator: ":").last ?? "") ?? 5272 }
    var controlHost: String { URLComponents(string: control)?.host ?? control }
}

/// The Taskdesk network inside the app: mesh/mobile (Go, gomobile, scripts/mesh-ios.sh) runs a userspace node of the
/// server's own network and a proxy on 127.0.0.1 that only answers requests carrying its per-start secret. No VPN
/// profile, no Network Extension, no Tailscale app: only the app's own requests go over it.
///
/// The node runs while the app is in front and stops in the background (`TaskdeskApp`); the next request starts it
/// again (`ensure`), also a notification button's in the background. Each start has a new port and secret, so every
/// request is built against `current` right before it goes out (`API.ready`, `API.fresh`).
enum MeshNet {
    struct Endpoint: Equatable {
        var listen: String // "127.0.0.1:<port>"
        var secret: String
        var ip: String
        var baseURL: URL? { URL(string: "http://\(listen)") }
    }

    /// The header with the per-start secret (meshclient.SecretName).
    static let header = "X-Taskdesk-Net"

    private static let lock = NSLock()
    nonisolated(unsafe) private static var running: Endpoint?
    /// The server the running node belongs to.
    nonisolated(unsafe) private static var runningFor: MeshServer?
    /// Start and Stop block (joining takes seconds): one serial queue, so they never overlap.
    private static let queue = DispatchQueue(label: "dev.taskdesk.mesh")

    /// The running node's proxy, nil while it is stopped.
    static var current: Endpoint? { lock.withLock { running } }

    /// Tests only: a node "running" at this address.
    static func setCurrentForTests(_ e: Endpoint?) { lock.withLock { running = e } }

    /// mobile.Start's answer: {"listen":"127.0.0.1:<port>","secret":"…","ip":"…"}. The proxy must be on loopback.
    static func endpoint(from json: String) -> Endpoint? {
        guard let o = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any],
              let listen = o["listen"] as? String, let secret = o["secret"] as? String, secret.count >= 32,
              listen.hasPrefix("127.0.0.1:"), Int(listen.dropFirst("127.0.0.1:".count)) != nil else { return nil }
        return Endpoint(listen: listen, secret: secret, ip: o["ip"] as? String ?? "")
    }

    /// The node for this server, started when it is not running. The join key goes in only until the node is
    /// registered (its keys are then in the state folder) and is deleted after the first start that worked.
    static func ensure(_ server: MeshServer) async throws -> Endpoint {
        if let e = lock.withLock({ runningFor == server ? running : nil }) { return e }
        return try await withCheckedThrowingContinuation { c in
            queue.async {
                if let e = lock.withLock({ runningFor == server ? running : nil }) { return c.resume(returning: e) }
                if lock.withLock({ running != nil }) { // another server's node (a new pairing): end it first
                    lock.withLock { running = nil; runningFor = nil }
                    MobileStop()
                }
                let key = readKey() ?? ""
                let dir = stateDir(server)
                try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                var err: NSError?
                let json = MobileStart(server.control, key, dir.path, hostname, server.target, &err)
                if let err { return c.resume(throwing: APIError.mesh(err.localizedDescription)) }
                guard let e = endpoint(from: json) else { return c.resume(throwing: APIError.mesh("unexpected answer from the network")) }
                lock.withLock { running = e; runningFor = server }
                if !key.isEmpty { deleteKey() }
                c.resume(returning: e)
            }
        }
    }

    /// Ends the node (the app went to the background). The next request starts it again.
    static func stop() {
        guard current != nil else { return }
        lock.withLock { running = nil; runningFor = nil }
        queue.async { MobileStop() }
    }

    /// Leaves the server for good (unpair, or a new pairing): the node, its keys and a join key not used yet.
    /// `after`: a last request that must still go out over the node (Push.forget), at most 5 s.
    static func forget(_ server: MeshServer, after: Task<Void, Never>? = nil) {
        deleteKey()
        let end = {
            lock.withLock { running = nil; runningFor = nil }
            queue.async {
                MobileStop()
                try? FileManager.default.removeItem(at: stateDir(server))
            }
        }
        guard let after else { return end() }
        let gen = lock.withLock { forgetting += 1; return forgetting }
        Task {
            _ = await withTaskGroup(of: Void.self) { g in
                g.addTask { await after.value }
                g.addTask { try? await Task.sleep(for: .seconds(5)) }
                await g.next()
                g.cancelAll()
            }
            // A pairing since then (a new node) is not ended by the old unpair.
            if lock.withLock({ forgetting == gen }) && UserDefaults.standard.data(forKey: "mesh") == nil { end() }
        }
    }
    nonisolated(unsafe) private static var forgetting = 0

    /// One state folder per server, in Application Support (not backed up: a restored phone pairs again).
    static func stateDir(_ server: MeshServer) -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("TaskdeskNet", isDirectory: true)
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        var b = base
        var v = URLResourceValues()
        v.isExcludedFromBackup = true
        try? b.setResourceValues(v)
        let safe = server.controlHost.filter { $0.isLetter || $0.isNumber || $0 == "." || $0 == "-" }
        return base.appendingPathComponent(safe.isEmpty ? "server" : safe, isDirectory: true)
    }

    /// The device's name on the network ("iphone", "ipad"; the server adds a suffix when the name is taken).
    /// From the hardware model ("iPad14,1"), so it needs no main thread; the simulator says what it simulates.
    static let hostname: String = {
        var u = utsname()
        uname(&u)
        let machine = withUnsafeBytes(of: &u.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        let model = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] ?? machine
        return model.hasPrefix("iPad") ? "ipad" : "iphone"
    }()

    // The join key until the first start: the Keychain, this device only.
    private static let keyService = "dev.taskdesk.mesh.joinkey"

    static func saveKey(_ key: String) {
        deleteKey()
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keyService,
                                kSecValueData as String: Data(key.utf8),
                                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        SecItemAdd(q as CFDictionary, nil)
    }

    private static func readKey() -> String? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keyService,
                                kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    private static func deleteKey() {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keyService] as CFDictionary)
    }
}
