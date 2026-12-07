// A click into a Taskdesk window while another app is active also makes Taskdesk the active app.
// The windows take the first click (acceptFirstMouse, so a card's button works on the first click), and with it
// macOS lets the page have the click without bringing the app forward: the window looked open, but the menu bar,
// the keyboard and ⌘-Tab still belonged to the other app. main.cjs ('window:clicked') activates the app then.
const { contextBridge, ipcRenderer } = require('electron');

window.addEventListener('mousedown', () => ipcRenderer.send('window:clicked'), true);

// The private window comes to the front too when one of its tasks newly needs the person (main.cjs 'window:front').
// Its own name: the page treats a window.taskdeskApp as the main window's full set of calls (Artifact.tsx, approval.ts).
contextBridge.exposeInMainWorld('taskdeskFront', () => ipcRenderer.invoke('window:front'));
// The folder button (web/folderrefs.ts): this computer's own Open dialog for files and folders (main.cjs 'pick:paths').
contextBridge.exposeInMainWorld('taskdeskPick', () => ipcRenderer.invoke('pick:paths'));
