const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const NotesService = require('./src/notesService');
const chokidar = require('chokidar');

let win;
const notesService = new NotesService();
let watcher; // chokidar watcher for external changes
const recentInternalSaves = new Map(); // path -> timestamp to filter our own saves

async function createWindow() {
  await notesService.initialize();
  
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
  const result = await notesService.updateNote(relPath, bodyContent);
  const fullPath = path.join(process.cwd(), relPath);
  recentInternalSaves.set(fullPath, Date.now());
  return result;
});

function setupWatcher() {
  if (watcher) return;
  watcher = chokidar.watch(notesService.settings.notes_directory, { ignoreInitial: true, depth: 1 });
  const toRel = p => p.replace(/\\/g,'/').replace(process.cwd().replace(/\\/g,'/') + '/', '');
  watcher.on('change', async (filePath) => {
    if (!filePath.endsWith('.md')) return;
    // Ignore very recent internal save (within 1.5s)
    const ts = recentInternalSaves.get(filePath);
    if (ts && Date.now() - ts < 1500) return;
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
