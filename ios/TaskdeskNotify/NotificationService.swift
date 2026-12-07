import UserNotifications

/// Opens a sealed notification from the Taskdesk push relay (PushSeal.swift): Apple delivers "Taskdesk / A task needs
/// you", this puts in the real question, its buttons and the task to open. Not sealed, or it cannot be opened: shown as
/// it came.
final class NotificationService: UNNotificationServiceExtension {
    private var handler: ((UNNotificationContent) -> Void)?
    private var content: UNMutableNotificationContent?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else { return contentHandler(request.content) }
        handler = contentHandler
        self.content = content
        if let e = content.userInfo["e"] as? String, let key = PushSeal.key(), let payload = PushSeal.open(e, key: key) {
            PushSeal.apply(payload, to: content)
        }
        contentHandler(content)
        handler = nil
    }

    override func serviceExtensionTimeWillExpire() {
        if let handler, let content { handler(content) }
    }
}
