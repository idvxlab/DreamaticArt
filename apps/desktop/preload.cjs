const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dreamaticDesktop', {
  update: (action, value) => ipcRenderer.invoke('dreamatic-update', action, value),
  copyPublicationLink: (url) => ipcRenderer.invoke('dreamatic-copy-publication-link', url),
});
