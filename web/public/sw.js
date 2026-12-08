// Taskdesk's service worker: shows Web Push notifications (server/webpush.ts) while no Taskdesk tab is open, and opens
// the task on a click. Nothing is cached here: the app always loads fresh from the service.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let n = {};
  try {
    n = e.data ? e.data.json() : {};
  } catch {
    n = { title: 'Taskdesk', body: e.data ? e.data.text() : '' };
  }
  const tag = n.taskId ? `taskdesk-${n.taskId}` : n.tag ? `taskdesk-${n.tag}` : undefined;
  e.waitUntil(
    self.registration.showNotification(n.title || 'Taskdesk', {
      body: n.body || '',
      // The same tag as the open tab's own notification (web/notify.ts): one notification per task, the newest.
      tag,
      renotify: !!tag,
      icon: '/icon-512.png',
      requireInteraction: !!n.urgent,
      data: { taskId: n.taskId || null, url: n.url || (n.taskId ? `/?task=${encodeURIComponent(n.taskId)}` : '/') },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { taskId, url } = e.notification.data || {};
  e.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const tab = tabs.find((c) => new URL(c.url).origin === self.location.origin);
      if (tab) {
        await tab.focus();
        tab.postMessage({ type: 'taskdesk-open', taskId, url });
        return;
      }
      await self.clients.openWindow(url || '/');
    })(),
  );
});
