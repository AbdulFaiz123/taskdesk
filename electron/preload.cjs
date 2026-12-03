// Preload of the Taskdesk window only (webviews never get it). It gives the page two calls for the
// artifact preview sign-in. Cookie values stay in the main process; the page only sees profile names and counts.
const { contextBridge, ipcRenderer } = require('electron');
// Same as activate-preload.cjs (a sandboxed preload cannot require a file of its own).
window.addEventListener('mousedown', () => ipcRenderer.send('window:clicked'), true);

contextBridge.exposeInMainWorld('taskdeskApp', {
  chromeProfiles: () => ipcRenderer.invoke('claude-session:profiles'),
  useChromeSignIn: (dir) => ipcRenderer.invoke('claude-session:import', String(dir)),
  // Start or stop dictation (the mic button in the reply box); the text goes where the cursor is.
  dictate: () => ipcRenderer.invoke('dictation:toggle'),
  // Update Now (⇧U, ⌘K, Taskdesk › Update Now): the newest Taskdesk for this Mac.
  updateNow: () => ipcRenderer.invoke('update:now'),
  // A task newly needs the person: the window comes to the front (main.cjs 'window:front').
  bringToFront: () => ipcRenderer.send('window:front'),
  // Approval cards: open the passkey page of another site in a small window, and close it after the approval.
  openApproval: (url) => ipcRenderer.invoke('approval:open', String(url)),
  closeApproval: (url) => ipcRenderer.invoke('approval:close', String(url)),
});
