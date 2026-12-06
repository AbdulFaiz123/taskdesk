// Preload of the Taskdesk window only (webviews never get it). It gives the page two calls for the
// artifact preview sign-in. Cookie values stay in the main process; the page only sees profile names and counts.
const { contextBridge, ipcRenderer } = require('electron');
// Same as activate-preload.cjs (a sandboxed preload cannot require a file of its own).
window.addEventListener('mousedown', () => ipcRenderer.send('window:clicked'), true);

// Update Now's steps (web/updateprogress.ts): the last one now (after a reload), and every next one.
const updateProgress = {
  updateProgress: () => ipcRenderer.invoke('update:progress'),
  onUpdateProgress: (cb) => {
    const on = (_e, p) => cb(p);
    ipcRenderer.on('update:progress', on);
    return () => ipcRenderer.removeListener('update:progress', on);
  },
};

contextBridge.exposeInMainWorld('taskdeskApp', {
  chromeProfiles: () => ipcRenderer.invoke('claude-session:profiles'),
  useChromeSignIn: (dir) => ipcRenderer.invoke('claude-session:import', String(dir)),
  // Start or stop dictation (the mic button in the reply box); the text goes where the cursor is.
  dictate: () => ipcRenderer.invoke('dictation:toggle'),
  // Mac only (the page checks for the calls): the first-start permissions screen (Taskdesk's own macOS permissions,
  // and ask for one: prompt or System Settings pane) and Update Now (⇧U, ⌘K, Taskdesk › Update Now: the newest
  // Taskdesk for this Mac). On Linux the app is only a window on a server, which updates itself.
  ...(process.platform === 'darwin'
    ? {
        permissions: () => ipcRenderer.invoke('permissions:status'),
        askPermission: (kind) => ipcRenderer.invoke('permissions:ask', String(kind)),
        updateNow: () => ipcRenderer.invoke('update:now'),
        ...updateProgress,
      }
    : process.platform === 'win32'
      ? // The installed Windows app updates itself from GitHub Releases (updater.cjs); Update Now gets the newest
        // at once and restarts into it. Answers 'restarting', 'downloading', 'latest', 'error' or 'off'.
        { updateNow: () => ipcRenderer.invoke('update:now'), ...updateProgress }
      : {}),
  // Settings › Behavior "Chrome on the right at start": on the Mac and on Windows, where Taskdesk puts Chrome next to itself.
  ...(process.platform === 'darwin' || process.platform === 'win32'
    ? {
        chromeAtStart: () => ipcRenderer.invoke('chrome-at-start:get'),
        setChromeAtStart: (on) => ipcRenderer.invoke('chrome-at-start:set', !!on),
      }
    : {}),
  // A task newly needs the person: the window comes to the front (main.cjs 'window:front'); true when it did.
  bringToFront: () => ipcRenderer.invoke('window:front'),
  // A picture of this window for a bug report (main.cjs 'window:capture'): a JPEG data URL, or null.
  capture: () => ipcRenderer.invoke('window:capture'),
  // Approval cards: open the passkey page of another site in a small window, and close it after the approval.
  openApproval: (url) => ipcRenderer.invoke('approval:open', String(url)),
  closeApproval: (url) => ipcRenderer.invoke('approval:close', String(url)),
});
