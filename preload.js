const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  listNotes: () => ipcRenderer.invoke('list-notes'),
  readNote: (p) => ipcRenderer.invoke('read-note', p),
  listNoteHistory: (p) => ipcRenderer.invoke('list-note-history', p),
  listDeletedNotes: () => ipcRenderer.invoke('list-deleted-notes'),
  cleanupDeletedNotes: () => ipcRenderer.invoke('cleanup-deleted-notes'),
  readNoteRevision: (p, revisionId) => ipcRenderer.invoke('read-note-revision', p, revisionId),
  restoreNoteRevision: (p, revisionId) => ipcRenderer.invoke('restore-note-revision', p, revisionId),
  createNote: (title, content = '') => ipcRenderer.invoke('create-note', title, content),
  createNoteWithSlug: (title, slug, content = '') => ipcRenderer.invoke('create-note-with-slug', title, slug, content),
  saveNote: (p, body, options = {}) => ipcRenderer.invoke('save-note', p, body, options),
  toggleTask: (notePath, taskLine, checked) => ipcRenderer.invoke('toggle-task', notePath, taskLine, checked),
  renameNote: (path, newTitle) => ipcRenderer.invoke('rename-note', path, newTitle),
  deleteNote: (relPath) => ipcRenderer.invoke('delete-note', relPath),
  search: (q) => ipcRenderer.invoke('search', q),
  rebuildIndexes: () => ipcRenderer.invoke('rebuild-indexes'),
  getDiagnostics: () => ipcRenderer.invoke('get-diagnostics'),
  getIndexHealth: () => ipcRenderer.invoke('get-index-health'),
  attachFile: (notePath, fileName, base64Data) => ipcRenderer.invoke('attach-file', notePath, fileName, base64Data),
  listAttachments: (notePath) => ipcRenderer.invoke('list-attachments', notePath),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openAttachment: (relPath) => ipcRenderer.invoke('open-attachment', relPath),
  openLinkedFile: (linkPath) => ipcRenderer.invoke('open-linked-file', linkPath),
  getWorkspacePath: () => ipcRenderer.invoke('get-workspace-path'),
  linkStats: () => ipcRenderer.invoke('link-stats'),
  onMenuCommand: (callback) => ipcRenderer.on('menu-command', (event, command) => callback(command)),
  onIndexesRebuilt: (callback) => ipcRenderer.on('indexes-rebuilt', () => callback()),
  onIndexHealthChanged: (callback) => ipcRenderer.on('index-health-changed', (event, data) => callback(data)),
  onCollectionChanged: (callback) => ipcRenderer.on('collection-changed', (event, data) => callback(data)),
  onNotesStateChanged: (callback) => ipcRenderer.on('notes-state-changed', (event, data) => callback(data)),
  
  // Collection management API
  getCurrentCollection: () => ipcRenderer.invoke('get-current-collection'),
  openCollection: (path) => ipcRenderer.invoke('open-collection', path),
  validateCollection: (path) => ipcRenderer.invoke('validate-collection', path),
  
  // UI Automation API for testing
  uiGetState: () => ipcRenderer.invoke('ui-get-state'),
  uiOpenNote: (slug) => ipcRenderer.invoke('ui-open-note', slug),
  uiTypeInEditor: (text, append = true) => ipcRenderer.invoke('ui-type-in-editor', text, append),
  uiWaitForAutosave: (timeoutMs = 5000) => ipcRenderer.invoke('ui-wait-for-autosave', timeoutMs),
  uiClickDebugButton: () => ipcRenderer.invoke('ui-click-debug-button'),
  uiGetDebugLogs: (lastN = 10) => ipcRenderer.invoke('ui-get-debug-logs', lastN),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  clipboardAction: (action) => ipcRenderer.invoke('clipboard-action', action),
  highlightCode: (code, language) => ipcRenderer.invoke('highlight-code', code, language),
  highlightAuto: (code) => ipcRenderer.invoke('highlight-auto', code),
  autosaveDelayMs: Number(process.env.NOTES_AT_WORK_AUTOSAVE_MS || 0) || null,
  // Logging API: send log messages to main process
  logMessage: (level, message) => ipcRenderer.send('renderer-log-message', { level, message })
});
