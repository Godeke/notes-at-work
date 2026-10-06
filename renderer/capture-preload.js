const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('captureApi', {
  getContext: () => ipcRenderer.invoke('capture-context'),
  save: (content, target) => ipcRenderer.invoke('capture-save', { content, target }),
  cancel: () => ipcRenderer.invoke('capture-cancel'),
  onOpen: callback => ipcRenderer.on('capture-opened', () => callback())
});
