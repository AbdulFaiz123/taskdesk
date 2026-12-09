// Preload of the dictation popup (text with a Copy button, shown when no text box is focused).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('popup', {
  on: (fn) => ipcRenderer.on('dictpopup:text', (_e, text) => fn(text)),
  copy: (text) => ipcRenderer.send('dictpopup:copy', String(text)),
  close: () => ipcRenderer.send('dictpopup:close'),
});
