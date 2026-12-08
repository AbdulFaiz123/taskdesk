import CryptoKit
import Foundation
import Security
import UserNotifications

/// End-to-end sealed notifications (server/pushrelay.ts, push-relay/README.md). The public app is reached through the
/// Taskdesk push relay when its server has no Apple push key: this phone makes a random AES-256 key and gives it only
/// to its own server (Push.send), which seals every notification with it. Apple and the relay only see
/// "Taskdesk / A task needs you" and the blob `e`; the notification service extension (TaskdeskNotify) opens it here.
/// Shared by the app and the extension: the key lives in a Keychain group both have (`TDPushKeychainGroup`).
enum PushSeal {
    static let aad = Data("taskdesk-push/v1".utf8)
    private static let service = "dev.taskdesk.push"
    private static let account = "seal-key"

    /// The Keychain group the app and its extension share (Info.plist, from the entitlements); nil in builds without it.
    static var group: String? {
        guard let g = Bundle.main.object(forInfoDictionaryKey: "TDPushKeychainGroup") as? String, !g.isEmpty, !g.contains("$(") else { return nil }
        return g
    }

    private static func query(_ group: String?) -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
        if let group { q[kSecAttrAccessGroup as String] = group }
        return q
    }

    /// This phone's key, nil when there is none yet.
    static func key() -> SymmetricKey? {
        var q = query(group)
        q[kSecReturnData as String] = true
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data, data.count == 32 else { return nil }
        return SymmetricKey(data: data)
    }

    /// The key for the server (base64), made on first use. Readable after the first unlock: a notification can come
    /// while the phone is locked. nil when the shared group is missing (a build without the entitlements): then the
    /// server sends no sealed notifications to this phone.
    static func keyForServer() -> String? {
        if let k = key() { return k.withUnsafeBytes { Data($0) }.base64EncodedString() }
        guard let group else { return nil }
        let k = SymmetricKey(size: .bits256)
        let data = k.withUnsafeBytes { Data($0) }
        var add = query(group)
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        guard SecItemAdd(add as CFDictionary, nil) == errSecSuccess else { return nil }
        return data.base64EncodedString()
    }

    /// Unpaired: the next server gets a new key.
    static func forget() { SecItemDelete(query(group) as CFDictionary) }

    /// Opens a blob from the server: the notification's whole payload as the server built it.
    /// Anything else (too short, not base64, not JSON) gives nil and the notification shows as it came: the
    /// extension must never fail on a bad blob, or iOS drops the notification.
    static func open(_ sealed: String, key: SymmetricKey) -> [String: Any]? {
        // 12-byte nonce + 16-byte tag + at least one byte of text; shorter is never one of ours.
        guard sealed.count <= 8192, let raw = Data(base64Encoded: sealed), raw.count > 28, let box = try? AES.GCM.SealedBox(combined: raw),
              let plain = try? AES.GCM.open(box, using: key, authenticating: aad) else { return nil }
        return (try? JSONSerialization.jsonObject(with: plain)) as? [String: Any]
    }

    /// A push's userInfo with the sealed payload opened and merged in (the app's silent pushes and taps). Unsealed
    /// userInfo comes back as it is.
    static func opened(_ info: [AnyHashable: Any]) -> [AnyHashable: Any] {
        guard let e = info["e"] as? String, let k = key(), let payload = open(e, key: k) else { return info }
        var out = info
        out["e"] = nil
        for (k, v) in payload where k != "aps" { out[k] = v }
        return out
    }

    /// Puts the opened payload into the notification: its texts, buttons, thread and the fields a tap reads.
    static func apply(_ payload: [String: Any], to content: UNMutableNotificationContent) {
        let aps = payload["aps"] as? [String: Any] ?? [:]
        if let alert = aps["alert"] as? [String: Any] {
            // Empty texts never replace Apple's: a notification without title and body is not shown at all.
            if let t = alert["title"] as? String, !t.isEmpty { content.title = t }
            if let s = alert["subtitle"] as? String, !s.isEmpty { content.subtitle = s }
            if let b = alert["body"] as? String, !b.isEmpty { content.body = b }
        }
        if let c = aps["category"] as? String { content.categoryIdentifier = c }
        if let t = aps["thread-id"] as? String { content.threadIdentifier = t }
        // A priority task's card (server push.ts): time-sensitive, also when it came sealed through the relay, whose
        // outer aps knows nothing of it. Needs the app's time-sensitive entitlement; without it iOS shows it as active.
        if aps["interruption-level"] as? String == "time-sensitive" { content.interruptionLevel = .timeSensitive }
        var info = content.userInfo
        info["e"] = nil
        for (k, v) in payload where k != "aps" { info[k] = v }
        content.userInfo = info
    }
}
