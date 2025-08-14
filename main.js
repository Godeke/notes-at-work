const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const FileManager = require('./src/fileManager');
const IndexManager = require('./src/indexManager');
const SearchManager = require('./src/searchManager');
const SlugManager = require('./src/slugManager');
const chokidar = require('chokidar');

let win;
const fileManager = new FileManager();
const indexManager = new IndexManager();
const searchManager = new SearchManager(indexManager);
const slugManager = new SlugManager(fileManager.settings.notes_directory);
let watcher; // chokidar watcher for external changes
const recentInternalSaves = new Map(); // path -> timestamp to filter our own saves

async function createWindow() {
  await indexManager.loadIndexes();
  // Persist any structural repairs to link graph (inbound reconstruction)
  await indexManager.saveIndexes();
  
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
              await indexManager.rebuildIndexes();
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
  const notes = Object.entries(indexManager.titleIndex).map(([slug, relPath]) => ({ slug, path: relPath }));
  return { notes, linkStats: indexManager.getLinkStats() };
});

ipcMain.handle('read-note', async (e, relPath) => {
  const full = path.join(process.cwd(), relPath);
  const { metadata, content } = await fileManager.readNote(full);
  return { metadata, content };
});

ipcMain.handle('create-note', async (e, title) => {
  const slug = await slugManager.ensureUniqueSlug(slugManager.slugify(title));
  const filepath = await fileManager.createNoteWithSlug(title, slug, '');
  await indexManager.rebuildIndexes();
  return { slug, path: filepath.replace(/\\/g, '/').replace(process.cwd().replace(/\\/g, '/') + '/', ''), linkStats: indexManager.getLinkStats() };
});

ipcMain.handle('save-note', async (e, relPath, bodyContent) => {
  const full = path.join(process.cwd(), relPath);
  await fileManager.updateNote(full, bodyContent);
  // update index incrementally: re-read and add
  const { metadata, content } = await fileManager.readNote(full);
  indexManager.updateNoteTokensAndLinks(full, metadata.title || path.basename(full, '.md'), content);
  await indexManager.saveIndexes();
  recentInternalSaves.set(full, Date.now());
  return { ok: true, linkStats: indexManager.getLinkStats() };
});

function setupWatcher() {
  if (watcher) return;
  watcher = chokidar.watch(fileManager.settings.notes_directory, { ignoreInitial: true, depth: 1 });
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
    indexManager.removeFromIndex(filePath);
    await indexManager.saveIndexes();
    if (win && !win.isDestroyed()) win.webContents.send('note-removed', toRel(filePath));
  });
}

async function handleFileAddOrChange(filePath, channel) {
  try {
    const raw = await fileManager.readNote(filePath);
    indexManager.removeFromIndex(filePath); // safe even if not present
  indexManager.addToIndex(filePath, raw.metadata.title || path.basename(filePath, '.md'), raw.content);
  // ensure link graph stays in sync for externally edited files
  indexManager.updateLinksForNote(filePath, raw.content);
  await indexManager.saveIndexes();
    if (win && !win.isDestroyed()) win.webContents.send(channel, filePath.replace(/\\/g,'/').replace(process.cwd().replace(/\\/g,'/') + '/', ''));
  } catch (e) {
    // swallow
  }
}

ipcMain.handle('search', async (e, query) => {
  return searchManager.search(query);
});

ipcMain.handle('rebuild-indexes', async () => {
  await indexManager.rebuildIndexes();
  return true;
});

ipcMain.handle('link-stats', async () => {
  return indexManager.getLinkStats();
});

// Save attachment (image or other) for a note
ipcMain.handle('attach-file', async (e, relNotePath, fileName, base64Data) => {
  try {
    if (!relNotePath || !fileName || !base64Data) return { error: 'Missing parameters' };
    const noteSlug = path.basename(relNotePath, '.md');
    const buffer = Buffer.from(base64Data, 'base64');
    // Basic size guard (5MB)
    if (buffer.length > 5 * 1024 * 1024) return { error: 'File too large (max 5MB)' };
    const storedPath = await fileManager.saveAttachment(noteSlug, buffer, fileName);
    const rel = storedPath.replace(/\\/g,'/').replace(process.cwd().replace(/\\/g,'/') + '/', '');
    const fileUrl = 'file:///' + storedPath.replace(/\\/g,'/').replace(/^([A-Za-z]):\//, (m, d) => d.toUpperCase()+':/');
    return { path: rel, fileUrl };
  } catch (err) {
    return { error: err.message || 'Failed to save attachment' };
  }
});

ipcMain.handle('list-attachments', async (e, relNotePath) => {
  try {
    if (!relNotePath) return [];
    const noteSlug = path.basename(relNotePath, '.md');
    const files = await fileManager.listAttachments(noteSlug);
    return files.map(f => {
      const full = path.join(fileManager.settings.attachments_directory, noteSlug, f);
      const rel = full.replace(/\\/g,'/').replace(process.cwd().replace(/\\/g,'/') + '/', '');
      const fileUrl = 'file:///' + full.replace(/\\/g,'/').replace(/^([A-Za-z]):\//, (m, d) => d.toUpperCase()+':/');
      return { name: f, path: rel, fileUrl };
    });
  } catch (e) { return []; }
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
