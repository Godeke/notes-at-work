const { app, BrowserWindow, ipcMain } = require('electron');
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
  win = new BrowserWindow({
    width: 1100,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false, // Best practice: disable nodeIntegration
      contextIsolation: true  // Best practice: enable contextIsolation
    }
  });
  win.loadFile('renderer/index.html');

  // set up file watcher for external changes
  setupWatcher();
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// IPC handlers
ipcMain.handle('list-notes', async () => {
  // build a list from titleIndex
  return Object.entries(indexManager.titleIndex).map(([slug, relPath]) => ({ slug, path: relPath }));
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
  return { slug, path: filepath.replace(/\\/g, '/').replace(process.cwd().replace(/\\/g, '/') + '/', '') };
});

ipcMain.handle('save-note', async (e, relPath, bodyContent) => {
  const full = path.join(process.cwd(), relPath);
  await fileManager.updateNote(full, bodyContent);
  // update index incrementally: re-read and add
  const { metadata, content } = await fileManager.readNote(full);
  indexManager.removeFromIndex(full);
  indexManager.addToIndex(full, metadata.title || path.basename(full, '.md'), content);
  await indexManager.saveIndexes();
  recentInternalSaves.set(full, Date.now());
  return true;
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
