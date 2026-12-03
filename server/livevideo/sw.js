// Taskdesk's live video (server/livevideo.ts drives this over the browser's debugging pipe; nothing here runs on its
// own). The service worker finds the viewed tab, hands out a capture id for it and keeps the offscreen document that
// does the capture and the WebRTC connections.

/**
 * The tab the live view shows: by its DevTools target id (chrome.debugger.getTargets, no attach), so two tabs on the
 * same address never mix up. Else the active tab with this URL (the live view activates the tab it shows).
 */
self.tdTab = async (url, targetId) => {
  if (targetId && chrome.debugger?.getTargets) {
    const t = (await chrome.debugger.getTargets().catch(() => [])).find((x) => x.id === targetId && typeof x.tabId === 'number');
    if (t) return t.tabId;
  }
  const tabs = await chrome.tabs.query({});
  const same = tabs.filter((t) => t.url === url || t.pendingUrl === url);
  return (same.find((t) => t.active) ?? same[0] ?? tabs.find((t) => t.active))?.id ?? null;
};

/** A one-time id to capture this tab (Chrome allows it only for an allowlisted extension: --allowlisted-extension-id). */
self.tdStreamId = (tabId) =>
  new Promise((res, rej) =>
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => (id ? res(id) : rej(new Error(chrome.runtime.lastError?.message ?? 'no capture id')))),
  );

/** The offscreen document with the capture and the peer connections (one per Chrome). */
self.tdOffscreen = async () => {
  if (await chrome.offscreen.hasDocument()) return true;
  await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['USER_MEDIA'], justification: 'Live view of the server browser' });
  return true;
};
