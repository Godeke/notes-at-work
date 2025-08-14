const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  listNotes: () => ipcRenderer.invoke('list-notes'),
  readNote: (p) => ipcRenderer.invoke('read-note', p),
  createNote: (title) => ipcRenderer.invoke('create-note', title),
  saveNote: (p, body) => ipcRenderer.invoke('save-note', p, body),
  search: (q) => ipcRenderer.invoke('search', q),
  rebuildIndexes: () => ipcRenderer.invoke('rebuild-indexes'),
  attachFile: (notePath, fileName, base64Data) => ipcRenderer.invoke('attach-file', notePath, fileName, base64Data)
  , listAttachments: (notePath) => ipcRenderer.invoke('list-attachments', notePath)
  , openExternal: (url) => ipcRenderer.invoke('open-external', url)
  , openAttachment: (relPath) => ipcRenderer.invoke('open-attachment', relPath)
  , linkStats: () => ipcRenderer.invoke('link-stats')
  , onMenuCommand: (callback) => ipcRenderer.on('menu-command', (event, command) => callback(command))
  , onIndexesRebuilt: (callback) => ipcRenderer.on('indexes-rebuilt', () => callback())
});
