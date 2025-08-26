const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const NotesService = require('./src/notesService');
const chokidar = require('chokidar');

const fs = require('fs');
const logDir = path.join(__dirname, 'logs');
const logFile = path.join(logDir, 'app.log');

function writeLog(level, message) {
  const ts = new Date().toISOString();
  const line = `[${ts}] [${level}] ${message}\n`;
  fs.appendFile(logFile, line, err => {
    if (err) console.error('Failed to write log:', err);
  });
}

// Override main process console methods
const origLog = console.log;
const origError = console.error;
const origWarn = console.warn;
const origInfo = console.info;
console.log = (...args) => {
  origLog(...args);
  writeLog('log', args.join(' '));
};
console.error = (...args) => {
  origError(...args);
  writeLog('error', args.join(' '));
};
console.warn = (...args) => {
  origWarn(...args);
  writeLog('warn', args.join(' '));
};
console.info = (...args) => {
  origInfo(...args);
  writeLog('info', args.join(' '));
};

// Handle renderer log messages
ipcMain.on('renderer-log-message', (event, { level, message }) => {
  writeLog(`renderer:${level}`, message);
});

let win;
const notesService = new NotesService();
let watcher; // chokidar watcher for external changes
const recentInternalSaves = new Map(); // path -> timestamp to filter our own saves

// TEST: Main process startup logging
console.log('MAIN: Main process starting up');
console.log('MAIN: Log file path:', logFile);

async function createWindow() {
  console.log('MAIN: createWindow called');
  await notesService.initialize();
  console.log('MAIN: NotesService initialized');
  
  // DIAGNOSTIC: Check what IndexManager loaded
  const linkStats = notesService.indexManager.getLinkStats();
  console.log('MAIN: IndexManager loaded linkStats for:', Object.keys(linkStats));
  if (linkStats.target) {
    console.log(`MAIN: Target has ${linkStats.target.inbound} inbound links from [${linkStats.target.inboundFrom.join(',')}]`);
  } else {
    console.log('MAIN: WARNING - Target not found in linkStats');
  }
  
  win = new BrowserWindow({
    width: 1100,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false, // Best practice: disable nodeIntegration
      contextIsolation: true  // Best practice: enable contextIsolation
    }
  });
  
  // Create application menu
  createMenu();
  
  win.loadFile('renderer/index.html');

  // set up file watcher for external changes
  setupWatcher();
}

function createMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Rebuild Index',
          accelerator: 'CmdOrCtrl+R',
          click: async () => {
            if (win && !win.isDestroyed()) {
              // Trigger rebuild via the existing IPC mechanism
              await notesService.rebuildIndexes();
              win.webContents.send('indexes-rebuilt');
            }
          }
        },
        { type: 'separator' },
        {
          role: 'quit'
        }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectall' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        {
          label: 'Toggle Debug Log',
          accelerator: 'CmdOrCtrl+D',
          click: () => {
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu-command', 'toggle-debug');
            }
          }
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'close' }
      ]
    }
  ];

  // macOS specific menu adjustments
  if (process.platform === 'darwin') {
    template.unshift({
      label: app.getName(),
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    });

    // Window menu
    template[4].submenu = [
      { role: 'close' },
      { role: 'minimize' },
      { role: 'zoom' },
      { type: 'separator' },
      { role: 'front' }
    ];
  }

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// IPC handlers
ipcMain.handle('list-notes', async () => {
  return await notesService.listNotes();
});

ipcMain.handle('read-note', async (e, relPath) => {
  return await notesService.readNote(relPath);
});

ipcMain.handle('create-note', async (e, title) => {
  return await notesService.createNote(title);
});

ipcMain.handle('save-note', async (e, relPath, bodyContent) => {
  const fullPath = path.resolve(path.join(process.cwd(), relPath));
  recentInternalSaves.set(fullPath, Date.now());
  console.log('MAIN: Pre-marked internal save for:', fullPath);
  const result = await notesService.updateNote(relPath, bodyContent);
  console.log('MAIN: Internal save completed for:', fullPath);
  return result;
});

ipcMain.handle('rename-note', async (e, relPath, newTitle) => {
  try {
    const result = await notesService.renameNote(relPath, newTitle);
    console.log('MAIN: Note renamed successfully:', result);
    return result;
  } catch (error) {
    console.error('MAIN: Error renaming note:', error);
    return { error: error.message };
  }
});

function setupWatcher() {
  if (watcher) return;
  watcher = chokidar.watch(notesService.settings.notes_directory, { ignoreInitial: true, depth: 1 });
  const toRel = p => p.replace(/\\/g,'/').replace(process.cwd().replace(/\\/g,'/') + '/', '');
  watcher.on('change', async (filePath) => {
    if (!filePath.endsWith('.md')) return;
    // Ignore very recent internal save (within 1.5s)
    const resolvedPath = path.resolve(filePath);
    const ts = recentInternalSaves.get(resolvedPath);
    console.log('MAIN: File change detected:', resolvedPath, 'Recent save?', ts ? `${Date.now() - ts}ms ago` : 'No');
    if (ts && Date.now() - ts < 1500) {
      console.log('MAIN: Ignoring internal save');
      return;
    }
    console.log('MAIN: Processing external file change');
    await handleFileAddOrChange(filePath, 'note-updated');
  });
  watcher.on('add', async (filePath) => {
    if (!filePath.endsWith('.md')) return;
    await handleFileAddOrChange(filePath, 'note-added');
  });
  watcher.on('unlink', async (filePath) => {
    if (!filePath.endsWith('.md')) return;
    await notesService.handleExternalFileChange(filePath, 'unlink');
    if (win && !win.isDestroyed()) win.webContents.send('note-removed', toRel(filePath));
  });
}

async function handleFileAddOrChange(filePath, channel) {
  try {
    const result = await notesService.handleExternalFileChange(filePath, 'change');
    if (result.updated && win && !win.isDestroyed()) {
      win.webContents.send(channel, filePath.replace(/\\/g,'/').replace(process.cwd().replace(/\\/g,'/') + '/', ''));
    }
  } catch (e) {
    // swallow
  }
}

ipcMain.handle('search', async (e, query) => {
  return await notesService.search(query);
});

ipcMain.handle('rebuild-indexes', async () => {
  return await notesService.rebuildIndexes();
});

ipcMain.handle('link-stats', async () => {
  return notesService.getLinkStats();
});

// Save attachment (image or other) for a note
ipcMain.handle('attach-file', async (e, relNotePath, fileName, base64Data) => {
  try {
    const buffer = Buffer.from(base64Data, 'base64');
    return await notesService.saveAttachment(relNotePath, fileName, buffer);
  } catch (err) {
    return { error: err.message || 'Failed to save attachment' };
  }
});

ipcMain.handle('list-attachments', async (e, relNotePath) => {
  try {
    return await notesService.listAttachments(relNotePath);
  } catch (e) { 
    return []; 
  }
});

// Open external (http/https) URL safely
ipcMain.handle('open-external', async (e, url) => {
  try {
    if (typeof url !== 'string') return false;
    if (!/^https?:\/\//i.test(url)) return false; // only allow http(s)
    await shell.openExternal(url);
    return true;
  } catch { return false; }
});

// Open attachment relative path via shell
ipcMain.handle('open-attachment', async (e, relPath) => {
  try {
    if (!relPath || relPath.includes('..')) return false; // basic traversal guard
    const full = path.join(process.cwd(), relPath);
    await shell.openPath(full);
    return true;
  } catch { return false; }
});

// ========== UI AUTOMATION HANDLERS FOR TESTING ==========

// Get current UI state
ipcMain.handle('ui-get-state', async () => {
  if (!win || win.isDestroyed()) return { error: 'Window not available' };
  
  try {
    const state = await win.webContents.executeJavaScript(`
      (function() {
        return {
          currentPath: window.currentPath || null,
          currentSlug: window.currentPath ? window.currentPath.split('/').pop().replace(/\\.md$/, '') : null,
          editorContent: document.getElementById('editor').value,
          editorDisabled: document.getElementById('editor').disabled,
          noteTitle: document.getElementById('noteTitle').textContent,
          backlinksContent: document.getElementById('backlinks-body').textContent,
          backlinksHTML: document.getElementById('backlinks-body').innerHTML,
          linkStatsKeys: Object.keys(window.linkStats || {}),
          linkStatsForCurrentNote: window.currentPath && window.linkStats ? 
            window.linkStats[window.currentPath.split('/').pop().replace(/\\.md$/, '')] : null,
          debugLogCount: document.querySelectorAll('#debugLines > div').length
        };
      })()
    `);
    return state;
  } catch (error) {
    return { error: error.message };
  }
});

// Open a specific note
ipcMain.handle('ui-open-note', async (e, slug) => {
  if (!win || win.isDestroyed()) return { error: 'Window not available' };
  
  try {
    const result = await win.webContents.executeJavaScript(`
      (function() {
        const slugToPath = window.slugToPath || {};
        const path = slugToPath['${slug}'];
        if (!path) return { error: 'Note not found: ${slug}' };
        
        // Find the button for this note and click it
        const buttons = Array.from(document.querySelectorAll('#noteList button'));
        const targetButton = buttons.find(btn => btn.dataset.slug === '${slug}');
        if (targetButton) {
          targetButton.click();
          return { success: true, path: path };
        } else {
          return { error: 'Button not found for note: ${slug}' };
        }
      })()
    `);
    return result;
  } catch (error) {
    return { error: error.message };
  }
});

// Simulate typing in the editor
ipcMain.handle('ui-type-in-editor', async (e, text, append = true) => {
  if (!win || win.isDestroyed()) return { error: 'Window not available' };
  
  try {
    const result = await win.webContents.executeJavaScript(`
      (function() {
        const editor = document.getElementById('editor');
        if (editor.disabled) return { error: 'Editor is disabled' };
        
        const originalContent = editor.value;
        const newContent = ${append} ? originalContent + '${text}' : '${text}';
        
        editor.value = newContent;
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        
        return { 
          success: true, 
          originalLength: originalContent.length,
          newLength: newContent.length,
          addedText: '${text}'
        };
      })()
    `);
    return result;
  } catch (error) {
    return { error: error.message };
  }
});

// Wait for autosave to complete
ipcMain.handle('ui-wait-for-autosave', async (e, timeoutMs = 5000) => {
  if (!win || win.isDestroyed()) return { error: 'Window not available' };
  
  try {
    const result = await win.webContents.executeJavaScript(`
      (function() {
        return new Promise((resolve) => {
          const timeout = setTimeout(() => {
            resolve({ error: 'Autosave timeout after ${timeoutMs}ms' });
          }, ${timeoutMs});
          
          // Check if autosave is already complete
          const checkComplete = () => {
            const status = document.getElementById('autosaveStatus').textContent;
            if (status === 'Saved' || status === 'Idle') {
              clearTimeout(timeout);
              resolve({ success: true, finalStatus: status });
              return true;
            }
            return false;
          };
          
          if (checkComplete()) return;
          
          // Watch for status changes
          const observer = new MutationObserver(() => {
            if (checkComplete()) {
              observer.disconnect();
            }
          });
          
          const statusEl = document.getElementById('autosaveStatus');
          if (statusEl) {
            observer.observe(statusEl, { childList: true, characterData: true, subtree: true });
          }
        });
      })()
    `);
    return result;
  } catch (error) {
    return { error: error.message };
  }
});

// Click the debug button
ipcMain.handle('ui-click-debug-button', async () => {
  if (!win || win.isDestroyed()) return { error: 'Window not available' };
  
  try {
    const result = await win.webContents.executeJavaScript(`
      (function() {
        const debugBtn = document.getElementById('debugBtn');
        if (!debugBtn) return { error: 'Debug button not found' };
        
        debugBtn.click();
        return { success: true };
      })()
    `);
    return result;
  } catch (error) {
    return { error: error.message };
  }
});

// Get recent debug log entries
ipcMain.handle('ui-get-debug-logs', async (e, lastN = 10) => {
  if (!win || win.isDestroyed()) return { error: 'Window not available' };
  
  try {
    const result = await win.webContents.executeJavaScript(`
      (function() {
        const debugLines = document.querySelectorAll('#debugLines > div');
        const logs = Array.from(debugLines).slice(-${lastN}).map(line => line.textContent);
        return { logs: logs, totalCount: debugLines.length };
      })()
    `);
    return result;
  } catch (error) {
    return { error: error.message };
  }
});
