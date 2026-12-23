const { app, BrowserWindow, ipcMain: electronIpcMain, shell, Menu, dialog, clipboard, globalShortcut, net, protocol } = require('electron');
const { classifyNativeOpenPath, resolvePathWithinRoot } = require('./src/nativeFileSecurity');
const { MEDIA_SCHEME, createMediaRequestHandler, resolveNoteMedia } = require('./src/localMediaSecurity');
const { createSecureWebPreferences, isTrustedIpcEvent } = require('./src/electronSecurity');
const path = require('path');
const { spawn } = require('child_process');
const { collectionKey, tryLock, claimWindow, followLauncher, withConfigLock } = require('./src/collectionLock');
const NotesService = require('./src/notesService');
const { openDailyNote } = require('./src/dailyNoteManager');
const { buildNoteClipboard } = require('./src/noteClipboard');
const { buildNoteExport } = require('./src/noteExport');
const { buildWebCapture, fetchWebPage } = require('./src/webCapture');
const { saveCapture } = require('./src/quickCapture');
const { getForegroundWindow, restoreForegroundWindow } = require('./src/foregroundWindow');
const ConfigManager = require('./src/configManager');
const { moveNoteToCollection } = require('./src/noteCollectionMover');
const { AutosaveWorkerRunner } = require('./src/autosaveWorkerRunner');
const { createMcpHttpServer } = require('./src/mcpHttpServer');
const { McpTokenStore } = require('./src/mcpTokenStore');
const { checkForUpdate } = require('./src/updateChecker');
const chokidar = require('chokidar');
const hljs = require('highlight.js/lib/common');

const fs = require('fs');
const { OpenAiService } = require('./src/openAiService');
let openAiService;
function getOpenAiService() {
  if (!openAiService) openAiService = new OpenAiService({
    keyPath: path.join(app.getPath('userData'), 'openai-key.enc'),
    safeStorage: require('electron').safeStorage
  });
  return openAiService;
}

let win;
let captureWindow;
let captureService;
let captureOpening = null;
let captureSaving = false;
let capturePreviousWindow = null;
let capturePreviousHandle = null;
let captureShortcutRegistered = false;
const captureShortcut = process.env.NOTES_AT_WORK_CAPTURE_SHORTCUT || 'CommandOrControl+Shift+Space';
let paneMode = 'dual';
const ipcMain = {
  on(channel, handler) {
    electronIpcMain.on(channel, (event, ...args) => {
      if (!isTrustedIpcEvent(event, win)) return;
      return handler(event, ...args);
    });
  },
  handle(channel, handler) {
    electronIpcMain.handle(channel, (event, ...args) => {
      if (!isTrustedIpcEvent(event, win)) {
        throw new Error(`Blocked untrusted IPC sender for ${channel}`);
      }
      return trackCollectionWork(handler(event, ...args));
    });
  }
};

function getWritableAppRoot() {
  try {
    return app.getPath('userData');
  } catch (error) {
    return __dirname;
  }
}

ipcMain.handle('openai-status', () => getOpenAiService().status());
ipcMain.handle('openai-save-key', (_, key) => getOpenAiService().saveKey(key));
ipcMain.handle('openai-remove-key', () => getOpenAiService().removeKey());
ipcMain.handle('openai-generate', (_, payload) => getOpenAiService().generate(payload));
ipcMain.handle('openai-cancel', () => getOpenAiService().cancel());

function getLogFilePath() {
  return path.join(getWritableAppRoot(), 'logs', 'app.log');
}

function writeLog(level, message) {
  const ts = new Date().toISOString();
  const line = `[${ts}] [${level}] ${message}\n`;
  const logFile = getLogFilePath();
  fs.mkdir(path.dirname(logFile), { recursive: true }, (mkdirError) => {
    if (mkdirError) {
      safeConsoleWrite(origError, ['Failed to create log directory:', mkdirError]);
      return;
    }

    fs.appendFile(logFile, line, err => {
      if (err) safeConsoleWrite(origError, ['Failed to write log:', err]);
    });
  });
}

// Override main process console methods
const origLog = console.log;
const origError = console.error;
const origWarn = console.warn;
const origInfo = console.info;

function safeConsoleWrite(writer, args) {
  try {
    writer(...args);
  } catch (error) {
    if (error && error.code === 'EPIPE') return;
    throw error;
  }
}

console.log = (...args) => {
  safeConsoleWrite(origLog, args);
  writeLog('log', args.join(' '));
};
console.error = (...args) => {
  safeConsoleWrite(origError, args);
  writeLog('error', args.join(' '));
};
console.warn = (...args) => {
  safeConsoleWrite(origWarn, args);
  writeLog('warn', args.join(' '));
};
console.info = (...args) => {
  safeConsoleWrite(origInfo, args);
  writeLog('info', args.join(' '));
};

// Handle renderer log messages
ipcMain.on('renderer-log-message', (event, { level, message }) => {
  writeLog(`renderer:${level}`, message);
});

function normalizeHighlightLanguage(language) {
  if (!language || typeof language !== 'string') return '';

  const normalized = language.trim().toLowerCase();
  const aliases = {
    'c#': 'csharp',
    shellscript: 'bash',
    zsh: 'bash',
    console: 'shell',
    pwsh: 'powershell'
  };

  return aliases[normalized] || normalized;
}

function highlightCodeValue(code, language) {
  const normalizedLanguage = normalizeHighlightLanguage(language);
  if (!normalizedLanguage || !hljs.getLanguage(normalizedLanguage)) return null;
  const result = hljs.highlight(String(code || ''), {
    language: normalizedLanguage,
    ignoreIllegals: true
  });
  return { language: result.language || normalizedLanguage, value: result.value };
}

function highlightAutoValue(code) {
  const result = hljs.highlightAuto(String(code || ''));
  if (!result || !result.value) return null;
  return { language: result.language || '', value: result.value };
}

ipcMain.handle('highlight-code', async (event, code, language) => {
  return highlightCodeValue(code, language);
});

ipcMain.handle('highlight-auto', async (event, code) => {
  return highlightAutoValue(code);
});

ipcMain.handle('highlight-code-batch', async (event, blocks) => {
  if (!Array.isArray(blocks) || blocks.length > 200) return [];
  return blocks.map(block => {
    if (block?.skip) return null;
    const code = String(block?.code || '').slice(0, 500_000);
    return highlightCodeValue(code, block?.language) || highlightAutoValue(code);
  });
});

ipcMain.handle('copy-text', async (event, text) => {
  clipboard.writeText(String(text || ''));
  return true;
});

ipcMain.handle('copy-formatted-note', async (event, markdown) => {
  clipboard.write(buildNoteClipboard(markdown));
  return true;
});

ipcMain.handle('capture-web-excerpt', async (event, payload) => {
  const service = notesService;
  if (!payload || payload.collection !== service.collectionRoot) throw new Error('Collection changed. Reopen web capture in the intended collection.');
  const capture = buildWebCapture(payload);
  const operation = autosaveQueue.then(async () => {
    if (service !== notesService) throw new Error('Collection changed. Your excerpt was not saved.');
    const result = await service.createNote(capture.title, capture.content);
    emitNotesStateChanged('search-index-updated');
    return result;
  });
  autosaveQueue = operation.catch(() => {});
  return operation;
});
ipcMain.handle('fetch-web-page', async (event, url) => fetchWebPage(url));

ipcMain.handle('export-note', async (event, payload) => {
  if (!payload || !['html', 'pdf'].includes(payload.format) || typeof payload.content !== 'string') throw new Error('Invalid export request');
  const service = notesService;
  if (payload.collection !== service.collectionRoot) throw new Error('Collection changed. Open the note and export again.');
  const resolved = service.resolveCollectionNotePath(payload.path);
  const document = await buildNoteExport({ content: payload.content, title: payload.title,
    collectionRoot: service.collectionRoot, notePath: resolved.relPath });
  const choice = await dialog.showSaveDialog(win, {
    title: payload.format === 'pdf' ? 'Export Note as PDF' : 'Export Note as HTML',
    defaultPath: path.join(app.getPath('documents'), `${path.basename(resolved.relPath, '.md')}.${payload.format}`),
    filters: [{ name: payload.format === 'pdf' ? 'PDF document' : 'HTML document', extensions: [payload.format] }]
  });
  if (choice.canceled || !choice.filePath) return { canceled: true };
  if (path.extname(choice.filePath).toLowerCase() !== `.${payload.format}`) throw new Error(`Choose a .${payload.format} filename.`);
  let bytes = document.html;
  if (payload.format === 'pdf') {
    const temporary = await fs.promises.mkdtemp(path.join(require('os').tmpdir(), 'notes-at-work-export-'));
    let printWindow = null;
    try {
      const file = path.join(temporary, 'document.html');
      await fs.promises.writeFile(file, document.html, 'utf8');
      printWindow = new BrowserWindow({ show: false, webPreferences: {
        nodeIntegration: false, contextIsolation: true, sandbox: true, webviewTag: false,
        partition: `note-export-${require('crypto').randomUUID()}`
      } });
      printWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      printWindow.webContents.on('will-navigate', event => event.preventDefault());
      await printWindow.loadFile(file);
      await printWindow.webContents.executeJavaScript('Promise.all(Array.from(document.images, image => image.decode().catch(() => {}))).then(() => document.fonts.ready).then(() => true)');
      bytes = await printWindow.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    } finally {
      if (printWindow && !printWindow.isDestroyed()) printWindow.destroy();
      await fs.promises.rm(temporary, { recursive: true, force: true });
    }
  }
  await fs.promises.writeFile(choice.filePath, bytes);
  return { canceled: false, path: choice.filePath, warnings: document.warnings };
});

ipcMain.handle('clipboard-action', async (event, action) => {
  const webContents = event.sender;
  switch (action) {
    case 'cut':
      webContents.cut();
      return true;
    case 'copy':
      webContents.copy();
      return true;
    case 'paste':
      webContents.paste();
      return true;
    default:
      return false;
  }
});

let notesService;
const configManager = new ConfigManager(process.env.NOTES_AT_WORK_CONFIG_PATH || null);
const requestedCollection = process.env.NOTES_AT_WORK_OPEN_COLLECTION;
delete process.env.NOTES_AT_WORK_OPEN_COLLECTION;
let activeLock;
const retiringCollections = new Map();
let switchingCollection = false;
let watcher; // chokidar watcher for external changes
const recentInternalSaves = new Map(); // path -> timestamp to filter our own saves
let autosaveQueue = Promise.resolve();
let autosaveWorkerRunner = null;
let windowCloseSaveInProgress = false;
let indexHealthPromise = null;
let mcpHttpServer = null;
let mcpTokenStore = null;
let indexHealthState = {
  phase: 'idle',
  busy: false,
  label: 'Index ready',
  message: 'Index ready',
  progress: null,
  reason: null,
  changed: false,
  lastUpdatedAt: null
};
const INTERNAL_SAVE_IGNORE_MS = 5000;
const appIconPath = path.join(__dirname, 'build', 'icon.png');
const localAppDataRoot = process.env.LOCALAPPDATA || path.join(path.dirname(app.getPath('appData')), 'Local');
const localSessionDataPath = path.join(localAppDataRoot, 'notes-at-work', 'session-data');

try {
  app.setPath('sessionData', localSessionDataPath);
} catch (error) {
  console.error('MAIN: Failed to set sessionData path:', error);
}

protocol.registerSchemesAsPrivileged([{ scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true } }]);

function getCollectionRoot() {
  return notesService && notesService.collectionRoot ? notesService.collectionRoot : process.cwd();
}

function toNoteRel(filePath) {
  return path.relative(getCollectionRoot(), filePath).replace(/\\/g, '/');
}

function emitNotesStateChanged(reason, relPath = null) {
  if (win && !win.isDestroyed()) {
    win.webContents.send('notes-state-changed', { reason, relPath });
  }
}

function getIndexHealthState() {
  return {
    ...indexHealthState
  };
}

function emitIndexHealthChanged() {
  if (win && !win.isDestroyed()) {
    win.webContents.send('index-health-changed', getIndexHealthState());
  }
}

function sendMenuCommand(command, payload = null) {
  if (win && !win.isDestroyed()) {
    win.webContents.send('menu-command', command, payload);
  }
}

function setPaneMode(mode, options = {}) {
  if (!['dual', 'source', 'preview'].includes(mode)) return;
  paneMode = mode;
  createMenu();
  if (options.notifyRenderer !== false) {
    sendMenuCommand('set-pane-mode', mode);
  }
}

function emitMcpStatusChanged() {
  if (win && !win.isDestroyed()) {
    win.webContents.send('mcp-status-changed', getMcpServerStatus());
  }
}

function getMcpTokenStore() {
  if (!mcpTokenStore) mcpTokenStore = new McpTokenStore({
    tokenPath: path.join(app.getPath('userData'), 'mcp-token.enc'),
    safeStorage: require('electron').safeStorage
  });
  return mcpTokenStore;
}

async function ensureMcpHttpServer() {
  const authToken = await getMcpTokenStore().getToken();
  if (!mcpHttpServer) {
    mcpHttpServer = createMcpHttpServer({
      serviceProvider: () => notesService,
      trackRequest: trackCollectionWork,
      authToken
    });
  } else if (mcpHttpServer.getAuthToken() !== authToken) {
    // Another window replaced the token since this server was created.
    mcpHttpServer.setAuthToken(authToken);
  }
  return mcpHttpServer;
}

function getMcpServerStatus() {
  if (mcpHttpServer) {
    const status = mcpHttpServer.getStatus();
    const authToken = mcpHttpServer.getAuthToken();
    return {
      ...status,
      authToken,
      sseUrl: status.sseUrl
        ? `${status.sseUrl}?token=${encodeURIComponent(authToken)}`
        : null
    };
  }
  return {
        running: false,
        host: '127.0.0.1',
        port: null,
        url: null,
        mcpUrl: null,
        sseUrl: null,
        tools: ['search_notes', 'fetch_note', 'add_note'],
        authRequired: true
      };
}

async function startMcpServer() {
  const status = await (await ensureMcpHttpServer()).start();
  console.log('MAIN: MCP server running:', status.sseUrl || status.mcpUrl);
  emitMcpStatusChanged();
  return getMcpServerStatus();
}

async function resetMcpToken() {
  const authToken = await getMcpTokenStore().resetToken();
  if (mcpHttpServer) mcpHttpServer.setAuthToken(authToken);
  console.log('MAIN: MCP token replaced');
  emitMcpStatusChanged();
  return getMcpServerStatus();
}

async function stopMcpServer() {
  if (!mcpHttpServer) {
    return getMcpServerStatus();
  }
  const status = await mcpHttpServer.stop();
  console.log('MAIN: MCP server stopped');
  emitMcpStatusChanged();
  return getMcpServerStatus();
}

function setIndexHealthState(patch = {}) {
  indexHealthState = {
    ...indexHealthState,
    ...patch,
    lastUpdatedAt: new Date().toISOString()
  };
  emitIndexHealthChanged();
}

async function runManagedRebuild(reason = 'manual') {
  setIndexHealthState({
    phase: 'rebuilding',
    busy: true,
    label: 'Rebuilding index',
    message: 'Rebuilding indexes',
    reason,
    progress: null,
    changed: false
  });

  await notesService.rebuildIndexes((processed, total) => {
    setIndexHealthState({
      phase: 'rebuilding',
      busy: true,
      label: `Rebuilding ${processed}/${total}`,
      message: `Rebuilding indexes (${processed}/${total})`,
      reason,
      progress: { processed, total }
    });
  });

  setIndexHealthState({
    phase: 'ready',
    busy: false,
    label: 'Index ready',
    message: 'Index ready',
    reason,
    progress: null,
    changed: true
  });

  emitNotesStateChanged('index-rebuilt');
  if (win && !win.isDestroyed()) {
    win.webContents.send('indexes-rebuilt');
  }

  return true;
}

async function runDeferredIndexHealthCheck(reason = 'startup') {
  if (!notesService) return null;
  if (indexHealthPromise) return indexHealthPromise;

  setIndexHealthState({
    phase: 'checking',
    busy: true,
    label: 'Checking index',
    message: 'Checking index health',
    reason,
    progress: null,
    changed: false
  });

  indexHealthPromise = notesService.ensureIndexHealth({
    allowFullRebuild: true,
    onStatus: (status) => {
      const progress = status.progress || null;
      let label = 'Checking index';
      if (status.phase === 'repairing') label = 'Repairing index';
      if (status.phase === 'rebuilding') {
        label = progress && progress.total
          ? `Rebuilding ${progress.processed}/${progress.total}`
          : 'Rebuilding index';
      }

      setIndexHealthState({
        phase: status.phase || 'checking',
        busy: true,
        label,
        message: status.message || label,
        reason,
        progress
      });
    }
  }).then((result) => {
    if (result && result.changed) {
      emitNotesStateChanged(result.rebuilt ? 'index-rebuilt' : 'index-repaired');
      if (result.rebuilt && win && !win.isDestroyed()) {
        win.webContents.send('indexes-rebuilt');
      }
    }

    setIndexHealthState({
      phase: result && result.valid ? 'ready' : 'error',
      busy: false,
      label: result && result.valid ? 'Index ready' : 'Index issue',
      message: result && result.valid
        ? (result.rebuilt ? 'Index rebuilt in background' : (result.repaired ? 'Index repaired in background' : 'Index ready'))
        : 'Index validation still has issues',
      reason,
      progress: null,
      changed: Boolean(result && result.changed)
    });

    return result;
  }).catch((error) => {
    console.error('MAIN: Deferred index health check failed:', error);
    setIndexHealthState({
      phase: 'error',
      busy: false,
      label: 'Index issue',
      message: error.message || 'Deferred index health check failed',
      reason,
      progress: null,
      changed: false
    });
    return { ok: false, valid: false, error: error.message };
  }).finally(() => {
    indexHealthPromise = null;
  });

  return indexHealthPromise;
}

async function runAutosaveWorker(relPath, bodyContent, saveOptions = {}) {
  const workerSettings = {
    ...notesService.settings,
    collection_root: notesService.collectionRoot,
    enable_search_enrichment: false,
    enable_search_semantics: false
  };

  if (!autosaveWorkerRunner) autosaveWorkerRunner = new AutosaveWorkerRunner();
  const { result, indexState, workerDurationMs } = await autosaveWorkerRunner.run({
    settings: workerSettings,
    indexState: notesService.indexManager.serializeState(),
    relPath,
    bodyContent,
    saveOptions
  });

  if (indexState) {
    notesService.indexManager.hydrateState(indexState);
  }

  if (result && result.ok === true && notesService.settings.enable_search_enrichment !== false) {
    trackCollectionWork(notesService.enqueueSearchEnrichmentByRelPath(relPath, 'update')).catch((error) => {
      console.warn(`MAIN: Autosave enrichment enqueue failed for ${relPath}:`, error);
    });
  }

  console.log(`MAIN: Autosave worker completed in ${workerDurationMs.toFixed(2)}ms for ${relPath}`);
  return result;
}

// TEST: Main process startup logging
console.log('MAIN: Main process starting up');
console.log('MAIN: Log file path:', getLogFilePath());

// A switch can finish while watcher callbacks or IPC writes are still running.
// Keep the old locks until those requests and their background writes finish.
function trackCollectionWork(operation) {
  const pending = activeLock?.pending;
  if (pending && operation?.then) {
    pending.add(operation);
    const done = () => pending.delete(operation);
    operation.then(done, done);
  }
  return operation;
}

function retireCollection(lock, service) {
  const drained = Promise.allSettled([...lock.pending])
    .then(() => Promise.allSettled([service.searchEnrichmentManager.flush(), service.pdfAttachmentIndex?.running]))
    .finally(() => {
      lock.release();
      retiringCollections.delete(lock.key);
    });
  retiringCollections.set(lock.key, drained);
}

// A collection can also be selected through its data folder or notes folder.
async function lockCollection(folder, { initialize = null, moving = false } = {}) {
  const key = await collectionKey(folder);
  // A quick switch back must wait for this window's last saves to drain.
  await retiringCollections.get(key);
  const lock = { key, pending: new Set() };
  const acquire = moving ? tryLock : id => claimWindow(id, () => {
    if (retiringCollections.has(key)) return false;
    focusMainWindow();
  });
  const releaseRoot = await acquire(key);
  if (!releaseRoot) return null;
  try {
    if (initialize) await initialize(folder);
    const notesKey = await collectionKey(configManager.getCollectionPaths(folder).notes_directory);
    const releaseNotes = notesKey !== key ? await acquire(notesKey) : null;
    if (notesKey !== key && !releaseNotes) {
      releaseRoot();
      return null;
    }
    lock.release = () => {
      if (releaseNotes) releaseNotes();
      releaseRoot();
    };
    return lock;
  } catch (error) {
    releaseRoot();
    throw error;
  }
}

function focusMainWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createCollectionService(folder) {
  return new NotesService({
    ...configManager.getCollectionPaths(folder),
    enable_search_enrichment: true,
    enable_search_semantics: true,
    enable_pdf_search: true
  });
}

async function updateConfig(change) {
  await withConfigLock(configManager.configPath, async () => {
    const latest = new ConfigManager(configManager.configPath);
    await latest.loadConfig();
    change(latest);
    await latest.saveConfig();
    configManager.config = latest.config;
  });
}

async function rememberCollection(folder) {
  await updateConfig((latest) => {
    latest.config.currentCollection = folder;
    latest.addToRecentCollections(folder);
  });
}

// Automatic checks stay quiet unless there is a new version to offer.
async function runUpdateCheck({ automatic = false } = {}) {
  let update;
  try {
    update = await checkForUpdate({
      currentVersion: app.getVersion(),
      fetchImpl: (url, options) => net.fetch(url, options),
      url: process.env.NOTES_AT_WORK_UPDATE_URL || undefined
    });
  } catch (error) {
    console.warn('MAIN: Update check failed:', error.message);
    if (!automatic) await showUpdateMessage({
      type: 'warning',
      message: 'Could not check for updates',
      detail: error.message
    });
    return;
  }

  if (!update) {
    if (!automatic) await showUpdateMessage({
      type: 'info',
      message: `NotesAtWork ${app.getVersion()} is up to date`
    });
    return;
  }
  if (automatic && configManager.config.skippedUpdateVersion === update.version) return;

  const { response } = await showUpdateMessage({
    type: 'info',
    message: `NotesAtWork ${update.version} is available`,
    detail: `You have ${app.getVersion()}. Close all NotesAtWork windows before you run the new installer.`,
    buttons: ['Open Download Page', 'Later', 'Skip This Version'],
    defaultId: 0,
    cancelId: 1
  });
  if (response === 0) await shell.openExternal(update.pageUrl);
  if (response === 2) await updateConfig(latest => { latest.config.skippedUpdateVersion = update.version; });
}

async function showUpdateMessage(options) {
  if (!win || win.isDestroyed()) return { response: options.cancelId ?? 0 };
  return dialog.showMessageBox(win, { title: 'NotesAtWork Updates', noLink: true, ...options });
}

function reportUpdateError(error) {
  console.error('MAIN: Update action failed:', error.message);
}

function startAutomaticUpdateCheck() {
  // Development runs would always look out of date or unreleased.
  if (!app.isPackaged && !process.env.NOTES_AT_WORK_UPDATE_URL) return;
  if (configManager.config.checkForUpdates === false) return;
  runUpdateCheck({ automatic: true }).catch(reportUpdateError);
}

async function refreshRecentCollections() {
  await withConfigLock(configManager.configPath, async () => {
    const latest = new ConfigManager(configManager.configPath);
    await latest.loadConfig();
    const recent = latest.getRecentCollections();
    if (JSON.stringify(recent) !== JSON.stringify(configManager.getRecentCollections())) {
      configManager.config.recentCollections = recent;
      createMenu();
    }
  });
}

async function initializeFolder(folder) {
  await configManager.initializeCollection(folder);
}

async function createWindow() {
  const launcher = 'launcher:' + configManager.configPath;
  if (!requestedCollection && !await claimWindow(launcher, focusMainWindow)) return false;

  await withConfigLock(configManager.configPath, () => configManager.loadConfig());
  let folder = requestedCollection || configManager.getCurrentCollection();
  const validation = folder && await configManager.validateCollection(folder);
  let initialize = validation?.isEmpty ? initializeFolder : null;
  if (!validation?.valid) {
    if (requestedCollection) throw new Error(validation.error);
    folder = app.isPackaged ? path.join(app.getPath('userData'), 'default-collection') : process.cwd();
    await fs.promises.mkdir(folder, { recursive: true });
    initialize = app.isPackaged ? initializeFolder
      : root => fs.promises.mkdir(path.join(root, 'data', 'notes'), { recursive: true });
  }

  activeLock = await lockCollection(folder, { initialize });
  if (!activeLock) return false;
  notesService = createCollectionService(folder);
  await notesService.initialize({ deferHealthCheck: true });
  if (requestedCollection || folder !== configManager.getCurrentCollection()) await rememberCollection(folder);

  // Concurrent Chromium processes cannot share the same localStorage database.
  const preferences = createSecureWebPreferences(path.join(__dirname, 'preload.js'));
  if (requestedCollection) {
    let slot = 1;
    while (!await tryLock('session:' + localSessionDataPath + ':' + slot)) slot++;
    preferences.partition = 'persist:collection-window-' + slot;
    void followLauncher(launcher, focusMainWindow, registerCaptureShortcut);
  }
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
    icon: appIconPath,
    spellcheck: false,
    webPreferences: preferences
  });
  // Extra collection windows use their own session, so register it per window.
  win.webContents.session.protocol.handle(MEDIA_SCHEME, createMediaRequestHandler(getCollectionRoot));
  win.on('focus', () => {
    refreshRecentCollections().catch(error => console.warn('Failed to refresh collections:', error.message));
  });
  win.on('closed', () => {
    if (captureWindow && !captureWindow.isDestroyed()) captureWindow.destroy();
  });
  
  // Create application menu
  createMenu();
  
  win.loadFile('renderer/index.html');
  const appIndexPath = path.resolve(__dirname, 'renderer', 'index.html');
  const isAppIndexUrl = (url) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'file:') return false;
      return path.resolve(decodeURIComponent(parsed.pathname.replace(/^\/([A-Za-z]:)/, '$1'))) === appIndexPath;
    } catch {
      return false;
    }
  };
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppIndexUrl(url)) return;
    event.preventDefault();
    console.warn('MAIN: Blocked renderer navigation:', url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch((error) => {
        console.error('MAIN: Failed to open external URL:', error);
      });
    }
    return { action: 'deny' };
  });
  win.on('close', async (event) => {
    if (windowCloseSaveInProgress || win.isDestroyed()) return;

    event.preventDefault();
    windowCloseSaveInProgress = true;
    try {
      const result = await win.webContents.executeJavaScript(
        'window.__flushDirtyEditorBeforeClose ? window.__flushDirtyEditorBeforeClose() : Promise.resolve({ ok: true, skipped: true })',
        true
      );
      if (!result || result.ok !== true) {
        console.warn('MAIN: Window close save did not complete cleanly:', JSON.stringify(result || {}));
        windowCloseSaveInProgress = false;
        return;
      }
      win.webContents.session.flushStorageData();
      win.close();
    } catch (error) {
      console.error('MAIN: Failed to flush dirty editor before close:', error);
      windowCloseSaveInProgress = false;
    }
  });
  win.webContents.once('did-finish-load', () => {
    emitIndexHealthChanged();
    runDeferredIndexHealthCheck('startup').catch((error) => {
      console.error('MAIN: Startup deferred index health check failed:', error);
    });
  });

  setupWatcher();
  return true;
}

function createMenu() {
  // Build recent collections submenu
  const recentCollections = configManager.getRecentCollections();
  const recentSubmenu = recentCollections.length > 0 
    ? recentCollections.map(collectionPath => ({
        label: path.basename(collectionPath) + ` (${collectionPath})`,
        click: () => openCollection(collectionPath)
      }))
    : [{ label: 'No recent collections', enabled: false }];

  const moveDestinations = recentCollections.filter(collectionPath =>
    path.resolve(collectionPath).toLowerCase() !== path.resolve(getCollectionRoot()).toLowerCase()
  );
  const moveSubmenu = moveDestinations.length
    ? moveDestinations.map(collectionPath => ({
        label: path.basename(collectionPath) + ` (${collectionPath})`,
        click: () => win && !win.isDestroyed() && win.webContents.send('menu-command', 'move-note', collectionPath)
      }))
    : [{ label: 'No other known collections', enabled: false }];

  const template = [
    {
      label: 'Collection',
      submenu: [
        {
          label: 'New Collection...',
          click: newCollectionDialog
        },
        {
          label: 'Open Collection...',
          accelerator: 'CmdOrCtrl+O',
          click: () => openCollectionDialog()
        },
        {
          label: 'Open Collection in New Window...',
          id: 'open-collection-new-window',
          click: () => openCollectionDialog(true)
        },
        {
          label: 'Import Logseq Notes...',
          click: importLogseqNotesDialog
        },
        {
          label: 'Start / Stop MCP Server',
          click: () => sendMenuCommand('toggle-mcp-server')
        },
        {
          label: 'Recent Collections',
          submenu: recentSubmenu
        },
        {
          id: 'move-note-to-collection',
          label: 'Move Note to Other Collection',
          submenu: moveSubmenu
        },
        { type: 'separator' },
        {
          label: 'Deleted Notes',
          accelerator: 'CmdOrCtrl+Shift+Backspace',
          click: () => {
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu-command', 'open-deleted-notes');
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
      label: 'Note',
      submenu: [
        {
          label: 'New',
          accelerator: 'CmdOrCtrl+N',
          click: () => win && !win.isDestroyed() && win.webContents.send('menu-command', 'new-note')
        },
        {
          label: 'Rename',
          click: () => win && !win.isDestroyed() && win.webContents.send('menu-command', 'rename-note')
        },
        {
          id: 'delete-note',
          label: 'Delete',
          click: () => win && !win.isDestroyed() && win.webContents.send('menu-command', 'delete-note')
        },
        { type: 'separator' },
        {
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => win && !win.isDestroyed() && win.webContents.send('menu-command', 'save-note')
        },
        { type: 'separator' },
        {
          label: 'Attachments',
          accelerator: 'CmdOrCtrl+Shift+A',
          click: () => sendMenuCommand('attach-file')
        },
        {
          label: 'Note History',
          accelerator: 'CmdOrCtrl+Shift+H',
          click: () => {
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu-command', 'open-note-history');
            }
          }
        },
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
        { type: 'separator' },
        {
          label: 'Bold',
          accelerator: 'CmdOrCtrl+B',
          click: () => {
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu-command', 'format-bold');
            }
          }
        },
        {
          label: 'Italic',
          accelerator: 'CmdOrCtrl+I',
          click: () => {
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu-command', 'format-italic');
            }
          }
        },
        {
          label: 'Add Checkbox to Line',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => {
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu-command', 'format-checkbox');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Find in Note',
          accelerator: 'CmdOrCtrl+F',
          click: () => {
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu-command', 'find-in-note');
            }
          }
        },
        {
          label: 'Replace in Note',
          accelerator: 'CmdOrCtrl+H',
          click: () => {
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu-command', 'replace-in-note');
            }
          }
        },
        { type: 'separator' },
        { role: 'selectall' }
      ]
    },
    {
      label: 'Navigate',
      submenu: [
        { label: 'Home', click: () => sendMenuCommand('open-home-note') },
        { label: 'Incomplete Tasks', click: () => sendMenuCommand('open-incomplete-tasks') },
        { type: 'separator' },
        { label: 'Search Notes...', accelerator: 'CmdOrCtrl+K', click: () => sendMenuCommand('open-global-search') },
        { label: 'Command Palette...', accelerator: 'CmdOrCtrl+P', click: () => sendMenuCommand('open-command-palette') }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Toggle Sidebar', click: () => sendMenuCommand('toggle-sidebar') },
        { label: 'Toggle Word Wrap', click: () => sendMenuCommand('toggle-wrap') },
        { label: 'Toggle Line Numbers', click: () => sendMenuCommand('toggle-line-numbers') },
        {
          label: 'Note Panes',
          submenu: [
            { label: 'Editor and Preview', type: 'radio', checked: paneMode === 'dual', click: () => setPaneMode('dual') },
            { label: 'Editor Only', type: 'radio', checked: paneMode === 'source', click: () => setPaneMode('source') },
            { label: 'Preview Only', type: 'radio', checked: paneMode === 'preview', click: () => setPaneMode('preview') }
          ]
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        {
          label: 'Dual Pane',
          type: 'radio',
          checked: paneMode === 'dual',
          click: () => setPaneMode('dual')
        },
        {
          label: 'Source Only',
          type: 'radio',
          checked: paneMode === 'source',
          click: () => setPaneMode('source')
        },
        {
          label: 'Preview Only',
          type: 'radio',
          checked: paneMode === 'preview',
          click: () => setPaneMode('preview')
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
    },
    {
      label: 'Help',
      submenu: [
        { role: 'toggleDevTools' },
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
        {
          label: 'Manual',
          click: () => win && !win.isDestroyed() && win.webContents.send('menu-command', 'open-markdown-reference')
        },
        {
          label: 'Diagnostics',
          accelerator: 'CmdOrCtrl+R',
          click: () => win && !win.isDestroyed() && win.webContents.send('menu-command', 'open-diagnostics')
        },
        { type: 'separator' },
        {
          label: 'Check for Updates...',
          click: () => runUpdateCheck().catch(reportUpdateError)
        },
        {
          label: 'Check for Updates at Startup',
          type: 'checkbox',
          checked: configManager.config.checkForUpdates !== false,
          click: item => updateConfig(latest => { latest.config.checkForUpdates = item.checked; }).catch(reportUpdateError)
        }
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
    template.find(item => item.label === 'Window').submenu = [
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

async function openCollectionDialog(newWindow = false) {
  const result = await dialog.showOpenDialog(win, {
    title: 'Open Notes Collection',
    properties: ['openDirectory'],
    message: 'Select a folder to use as a notes collection'
  });

  if (!result.canceled && result.filePaths.length > 0) {
    const selectedPath = result.filePaths[0];
    if (!newWindow) return openCollection(selectedPath);
    const validation = await configManager.validateCollection(selectedPath);
    if (!validation.valid) return dialog.showErrorBox('Invalid Collection', validation.error);
    if (validation.isEmpty && !await confirmInitialization(validation)) return;
    const child = spawn(process.execPath, app.isPackaged ? [] : [app.getAppPath()], {
      env: { ...process.env, NOTES_AT_WORK_OPEN_COLLECTION: selectedPath },
      detached: true,
      stdio: 'ignore'
    });
    child.once('error', error => dialog.showErrorBox('Error Opening Collection', error.message));
    child.unref();
  }
}

async function newCollectionDialog() {
  const result = await dialog.showOpenDialog(win, {
    title: 'New Notes Collection',
    properties: ['openDirectory', 'createDirectory'],
    message: 'Select or create an empty folder for a new notes collection'
  });

  if (result.canceled || result.filePaths.length === 0) {
    return;
  }

  await openCollection(result.filePaths[0], true);
}

async function confirmInitialization(validation) {
  const response = await dialog.showMessageBox(win, {
    type: 'question',
    title: 'Collection Status',
    message: validation.message,
    buttons: ['Initialize Collection', 'Cancel'],
    defaultId: 0
  });
  return response.response === 0;
}

async function openCollection(collectionPath, creating = false) {
  if (switchingCollection) return false;
  switchingCollection = true;
  let candidateLock;
  let next;
  try {
    const validation = await configManager.validateCollection(collectionPath);
    if (!validation.valid) throw new Error(validation.error);
    if (creating && !validation.isEmpty) throw new Error('New Collection requires an empty folder. Use Open Collection... for an existing notes folder.');
    if (validation.isEmpty && !creating && !await confirmInitialization(validation)) return false;

    const key = await collectionKey(collectionPath);
    const same = key === activeLock.key;
    if (!same) {
      candidateLock = await lockCollection(collectionPath, { initialize: validation.isEmpty ? initializeFolder : null });
      if (!candidateLock) return false;
    }
    next = same ? notesService : createCollectionService(collectionPath);
    if (!same) await next.initialize({ deferHealthCheck: true });
    await indexHealthPromise;
    await autosaveQueue;
    const flush = await win.webContents.executeJavaScript('window.__flushDirtyEditorBeforeClose ? window.__flushDirtyEditorBeforeClose() : Promise.resolve({ ok: true })', true);
    if (!flush?.ok) throw new Error('Resolve unsaved note conflicts before switching collections.');

    await rememberCollection(collectionPath);
    if (!same) {
      if (watcher) await watcher.close();
      watcher = null;
      await autosaveQueue;
      if (autosaveWorkerRunner) await autosaveWorkerRunner.close();
      autosaveWorkerRunner = null;
      const previous = notesService;
      const previousLock = activeLock;
      notesService = next;
      activeLock = candidateLock;
      candidateLock = null;
      retireCollection(previousLock, previous);
    }

    // Update menu to reflect new recent collections
    createMenu();

    // Restart watcher for new collection
    setupWatcher();

    setIndexHealthState({
      phase: 'checking',
      busy: true,
      label: 'Checking index',
      message: 'Checking index health',
      reason: 'collection-switch',
      progress: null,
      changed: false
    });

    // Notify renderer to refresh
    if (win && !win.isDestroyed()) {
      win.webContents.send('collection-changed', {
        collection: collectionPath,
        validation: validation
      });
    }
    runDeferredIndexHealthCheck('collection-switch').catch((healthError) => {
      console.error('MAIN: Deferred collection health check failed:', healthError);
    });

    return true;

  } catch (error) {
    console.error('MAIN: Error opening collection:', error);
    await dialog.showErrorBox(
      'Error Opening Collection', 
      `Failed to open collection: ${error.message}`
    );
    setupWatcher();
    return false;
  } finally {
    if (candidateLock && next) retireCollection(candidateLock, next);
    else if (candidateLock) candidateLock.release();
    switchingCollection = false;
  }
}

app.whenReady().then(async () => {
  // Ensure user data directory exists
  try {
    const userDataPath = app.getPath('userData');
    const sessionDataPath = app.getPath('sessionData');
    console.log('MAIN: User data path:', userDataPath);
    console.log('MAIN: Session data path:', sessionDataPath);
  } catch (error) {
    console.error('MAIN: Error setting up user data path:', error);
  }
  
  if (!await createWindow()) return app.quit();
  if (!requestedCollection) {
    registerCaptureShortcut();
    win.webContents.once('did-finish-load', startAutomaticUpdateCheck);
  }
}).catch(error => {
  dialog.showErrorBox('Error Opening Collection', error.message);
  app.quit();
});

app.on('will-quit', () => globalShortcut.unregisterAll());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (captureWindow && !captureWindow.isDestroyed()) captureWindow.destroy();
  if (autosaveWorkerRunner) {
    autosaveWorkerRunner.close().catch((error) => {
      console.error('MAIN: Failed to stop autosave worker during quit:', error);
    });
    autosaveWorkerRunner = null;
  }
  if (mcpHttpServer) {
    mcpHttpServer.stop().catch((error) => {
      console.error('MAIN: Failed to stop MCP server during quit:', error);
    });
  }
});

function registerCaptureShortcut() {
  try {
    captureShortcutRegistered = globalShortcut.register(captureShortcut, () => {
      openCaptureWindow({ globalShortcut: true }).catch(error => console.error('Quick capture failed:', error.message));
    });
  } catch (error) { console.warn('Quick capture shortcut unavailable:', error.message); }
}

async function openCaptureWindow({ globalShortcut = false } = {}) {
  if (captureWindow && !captureWindow.isDestroyed() && captureWindow.isVisible()) {
    captureWindow.focus();
    return true;
  }
  if (captureOpening) return captureOpening;
  captureOpening = (async () => {
    capturePreviousWindow = BrowserWindow.getFocusedWindow();
    captureService = notesService;
    try { capturePreviousHandle = await getForegroundWindow(); }
    catch (error) { capturePreviousHandle = null; console.warn('Capture focus snapshot unavailable:', error.message); }
    // On a global shortcut Electron may still report the main window as focused
    // after Windows has switched to another application.
    if (globalShortcut && capturePreviousHandle) {
      capturePreviousWindow = BrowserWindow.getAllWindows().find(candidate => {
        const handle = candidate.getNativeWindowHandle();
        const value = handle.length === 8 ? handle.readBigUInt64LE() : handle.readUInt32LE();
        return value.toString() === capturePreviousHandle;
      }) || null;
    }
    if (captureService !== notesService) throw new Error('Collection changed while opening capture. Try again.');
    if (!captureWindow || captureWindow.isDestroyed()) {
      captureWindow = new BrowserWindow({
        width: 580, height: 540, minWidth: 400, minHeight: 400, show: false,
        title: 'Quick Capture', autoHideMenuBar: true,
        webPreferences: createSecureWebPreferences(path.join(__dirname, 'renderer', 'capture-preload.js'))
      });
      captureWindow.setMenu(null);
      captureWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      captureWindow.webContents.on('will-navigate', event => event.preventDefault());
      captureWindow.on('close', event => {
        event.preventDefault();
        if (!captureSaving) void returnFromCapture();
      });
      await captureWindow.loadFile(path.join(__dirname, 'renderer', 'capture.html'));
    } else captureWindow.webContents.send('capture-opened');
    captureWindow.show();
    captureWindow.focus();
    return true;
  })().finally(() => { captureOpening = null; });
  return captureOpening;
}

async function returnFromCapture() {
  try {
    if (!capturePreviousWindow) await restoreForegroundWindow(capturePreviousHandle);
  }
  catch (error) { console.warn('Capture focus restore unavailable:', error.message); }
  if (captureWindow && !captureWindow.isDestroyed()) captureWindow.hide();
  if (capturePreviousWindow && !capturePreviousWindow.isDestroyed()) capturePreviousWindow.focus();
}

ipcMain.handle('open-quick-capture', async () => openCaptureWindow());

function handleCapture(channel, handler) {
  electronIpcMain.handle(channel, (event, ...args) => {
    if (!isTrustedIpcEvent(event, captureWindow)) throw new Error('Blocked untrusted capture request');
    return handler(...args);
  });
}

handleCapture('capture-context', async () => {
  if (!captureService) throw new Error('Open Quick Capture again.');
  const response = await captureService.listNotes();
  return {
    collection: captureService.collectionRoot,
    notes: response.notes.filter(note => !captureService.isVirtualIncompleteTasksPath(note.path)),
    shortcut: captureShortcut.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl'),
    shortcutRegistered: captureShortcutRegistered
  };
});

handleCapture('capture-cancel', async () => { if (!captureSaving) await returnFromCapture(); return true; });
handleCapture('capture-save', async payload => {
  if (captureSaving) throw new Error('Capture is already saving.');
  const service = captureService;
  if (service !== notesService) throw new Error('The collection changed. Keep your draft, close capture, and open it again in the intended collection.');
  if (!payload || typeof payload !== 'object') throw new Error('Invalid capture');
  captureSaving = true;
  try {
    const flush = await win.webContents.executeJavaScript('window.__flushDirtyEditorBeforeClose ? window.__flushDirtyEditorBeforeClose() : Promise.resolve({ ok: true })', true);
    if (!flush || !flush.ok) throw new Error('The open note could not be saved. Resolve its save conflict before capturing.');
    const operation = autosaveQueue.then(async () => {
      if (service !== notesService) throw new Error('The collection changed. Your draft is still available.');
      const result = await saveCapture(service, payload);
      const fullPath = service.resolveCollectionNotePath(result.path).fullPath;
      recentInternalSaves.set(fullPath, Date.now());
      emitNotesStateChanged('note-updated', result.path);
      return result;
    });
    autosaveQueue = operation.catch(() => {});
    const result = await operation;
    await returnFromCapture();
    return result;
  } finally { captureSaving = false; }
});

// IPC handlers
ipcMain.on('set-pane-mode', (event, mode) => {
  setPaneMode(mode, { notifyRenderer: false });
});

ipcMain.handle('list-notes', async () => {
  return await notesService.listNotes();
});

ipcMain.handle('read-note', async (e, relPath) => {
  return await notesService.readNote(relPath);
});

ipcMain.handle('list-note-history', async (e, relPath) => {
  try {
    const revisions = await notesService.listNoteHistory(relPath);
    return {
      ok: true,
      currentPath: relPath,
      revisions
    };
  } catch (error) {
    return {
      ok: false,
      currentPath: relPath,
      error: error.message || 'Failed to load note history'
    };
  }
});

ipcMain.handle('list-deleted-notes', async () => {
  try {
    const deletedNotes = await notesService.listDeletedNotes();
    return {
      ok: true,
      deletedNotes
    };
  } catch (error) {
    return {
      ok: false,
      error: error.message || 'Failed to load deleted notes'
    };
  }
});

ipcMain.handle('cleanup-deleted-notes', async () => {
  try {
    return await notesService.cleanupDeletedNotes();
  } catch (error) {
    return {
      ok: false,
      error: error.message || 'Failed to clean up deleted notes'
    };
  }
});

ipcMain.handle('read-note-revision', async (e, relPath, revisionId) => {
  try {
    const revision = await notesService.readNoteRevision(relPath, revisionId);
    return {
      ok: true,
      currentPath: relPath,
      revisionId,
      revision
    };
  } catch (error) {
    return {
      ok: false,
      currentPath: relPath,
      revisionId,
      error: error.message || 'Failed to load note revision'
    };
  }
});

ipcMain.handle('restore-note-revision', async (e, relPath, revisionId) => {
  try {
    return await notesService.restoreNoteRevision(relPath, revisionId);
  } catch (error) {
    return {
      ok: false,
      currentPath: relPath,
      revisionId,
      error: error.message || 'Failed to restore note revision'
    };
  }
});

ipcMain.handle('create-note', async (e, title, content = '') => {
  const result = await notesService.createNote(title, content);
  emitNotesStateChanged('search-index-updated');
  return result;
});

ipcMain.handle('create-note-with-slug', async (e, title, slug, content = '') => {
  const result = await notesService.createNoteWithSlug(title, slug, content);
  emitNotesStateChanged('search-index-updated');
  return result;
});

ipcMain.handle('open-daily-note', async () => openDailyNote(notesService));

ipcMain.handle('save-note', async (e, relPath, bodyContent, options = {}) => {
  const fullPath = path.resolve(path.join(getCollectionRoot(), relPath));
  recentInternalSaves.set(fullPath, Date.now());
  console.log('MAIN: Pre-marked internal save for:', fullPath);
  const requestStartedAt = process.hrtime.bigint();

  const savePromise = autosaveQueue.then(async () => {
    const queueDelayMs = Number(process.hrtime.bigint() - requestStartedAt) / 1e6;
    let result;

    try {
      result = await runAutosaveWorker(relPath, bodyContent, options || {});
    } catch (error) {
      console.error(`MAIN: Autosave worker failed for ${relPath}, falling back to main-thread save:`, error);
      result = await notesService.updateNote(relPath, bodyContent, options || {});
    }

    if (!result || result.ok !== true) {
      recentInternalSaves.delete(fullPath);
      if (result && result.conflict) {
        console.warn(`MAIN: Save conflict returned for ${fullPath}`);
      }
    } else {
      recentInternalSaves.set(fullPath, Date.now());
      emitNotesStateChanged('search-index-updated');
    }
    const totalDurationMs = Number(process.hrtime.bigint() - requestStartedAt) / 1e6;
    console.log(
      `MAIN: Internal save completed for: ${fullPath} (queue=${queueDelayMs.toFixed(2)}ms total=${totalDurationMs.toFixed(2)}ms)`
    );
    return result;
  });

  autosaveQueue = savePromise.catch(() => {});
  return savePromise;
});

ipcMain.handle('toggle-task', async (e, relPath, taskLine, checked) => {
  const fullPath = path.resolve(path.join(getCollectionRoot(), relPath));
  recentInternalSaves.set(fullPath, Date.now());
  console.log('MAIN: Pre-marked internal task toggle for:', fullPath, 'line:', taskLine, 'checked:', checked);
  const requestStartedAt = process.hrtime.bigint();

  const togglePromise = autosaveQueue.then(async () => {
    const queueDelayMs = Number(process.hrtime.bigint() - requestStartedAt) / 1e6;
    const result = await notesService.toggleTask(relPath, taskLine, checked);
    emitNotesStateChanged('search-index-updated');
    recentInternalSaves.set(fullPath, Date.now());
    const totalDurationMs = Number(process.hrtime.bigint() - requestStartedAt) / 1e6;
    console.log(
      `MAIN: Task toggle completed for: ${fullPath} (queue=${queueDelayMs.toFixed(2)}ms total=${totalDurationMs.toFixed(2)}ms)`
    );
    return result;
  }).catch((error) => {
    recentInternalSaves.delete(fullPath);
    throw error;
  });

  autosaveQueue = togglePromise.catch(() => {});
  return togglePromise;
});

ipcMain.handle('move-note-to-collection', async (e, relPath, destinationCollection, sourceCollection, freshness) => {
  const source = notesService;
  const operation = autosaveQueue.then(async () => {
    if (source !== notesService || path.resolve(sourceCollection) !== path.resolve(getCollectionRoot())) {
      throw new Error('The active collection changed. Please retry the move');
    }
    const known = configManager.getRecentCollections().find(candidate =>
      path.resolve(candidate).toLowerCase() === path.resolve(destinationCollection).toLowerCase());
    if (!known) throw new Error('Choose a known collection from the Collection menu');
    const validation = await configManager.validateCollection(known);
    if (!validation.valid || validation.isEmpty) throw new Error('Open and initialize the destination collection first');
    const destinationLock = await lockCollection(known, { moving: true });
    if (!destinationLock) throw new Error('Close the destination collection before moving a note into it.');
    try {
      const target = new NotesService(configManager.getCollectionPaths(known));
      if (watcher) await watcher.close();
      watcher = null;
      return await moveNoteToCollection(source, target, relPath, freshness);
    } finally {
      destinationLock.release();
      setupWatcher();
    }
  });
  autosaveQueue = operation.catch(() => {});
  try { return await operation; } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('rename-note', async (e, relPath, newTitle) => {
  try {
    const result = await notesService.renameNote(relPath, newTitle);
    void notesService.refreshPdfAttachments().catch(error => console.warn('Attachment refresh failed:', error.message));
    emitNotesStateChanged('search-index-updated');
    console.log('MAIN: Note renamed successfully:', result);
    return result;
  } catch (error) {
    console.error('MAIN: Error renaming note:', error);
    return { error: error.message };
  }
});

ipcMain.handle('delete-note', async (e, relPath) => {
  try {
    const result = await notesService.deleteNote(relPath);
    void notesService.refreshPdfAttachments().catch(error => console.warn('Attachment refresh failed:', error.message));
    emitNotesStateChanged('search-index-updated');
    console.log('MAIN: Note deleted:', result);
    return result;
  } catch (error) {
    console.error('MAIN: Error deleting note:', error);
    return { error: error.message };
  }
});

function setupWatcher() {
  if (watcher) return;
  if (!notesService || !notesService.settings) return;
  
  const watchedService = notesService;
  if (watchedService.pdfAttachmentIndex) watchedService.pdfAttachmentIndex.onChange = () => {
    if (notesService === watchedService) emitNotesStateChanged('search-index-updated');
  };
  watcher = chokidar.watch([notesService.settings.notes_directory, notesService.settings.attachments_directory], { ignoreInitial: true, depth: 10 });
  watcher.on('all', (event, filePath) => {
    if (notesService !== watchedService || !/\.(pdf|png|jpe?g|webp|bmp)$/i.test(filePath) || !['add', 'change', 'unlink'].includes(event)) return;
    const relative = path.relative(watchedService.collectionRoot, filePath).replace(/\\/g, '/');
    watchedService.pdfAttachmentIndex?.invalidate(relative);
    void watchedService.refreshPdfAttachments().catch(error => console.warn('PDF indexing failed:', error.message));
  });
  const toRel = p => {
    return toNoteRel(p);
  };
  watcher.on('change', async (filePath) => {
    if (!filePath.endsWith('.md')) return;
    // Ignore very recent internal save to avoid reloading the current note after autosave.
    const resolvedPath = path.resolve(filePath);
    const ts = recentInternalSaves.get(resolvedPath);
    console.log('MAIN: File change detected:', resolvedPath, 'Recent save?', ts ? `${Date.now() - ts}ms ago` : 'No');
    if (ts && Date.now() - ts < INTERNAL_SAVE_IGNORE_MS) {
      console.log('MAIN: Ignoring internal save');
      return;
    }
    console.log('MAIN: Processing external file change');
    await handleFileAddOrChange(filePath, 'change', 'note-updated');
  });
  watcher.on('add', async (filePath) => {
    if (!filePath.endsWith('.md')) return;
    await handleFileAddOrChange(filePath, 'add', 'note-added');
  });
  watcher.on('unlink', async (filePath) => {
    if (!filePath.endsWith('.md')) return;
    await trackCollectionWork(watchedService.handleExternalFileChange(filePath, 'unlink'));
    emitNotesStateChanged('note-removed', toRel(filePath));
  });
}

async function importLogseqNotesDialog() {
  if (!win || win.isDestroyed()) return;

  const result = await dialog.showOpenDialog(win, {
    title: 'Import Logseq Notes',
    properties: ['openDirectory'],
    message: 'Select the Logseq graph folder that contains pages/'
  });

  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return;
  }

  const sourcePath = result.filePaths[0];
  const validation = await configManager.validateLogseqImportSource(sourcePath);
  if (!validation.valid) {
    dialog.showErrorBox('Invalid Logseq Source', validation.error);
    return;
  }

  const confirm = await dialog.showMessageBox(win, {
    type: 'question',
    title: 'Import Logseq Notes',
    message: `Import page notes from:\n${sourcePath}\n\ninto current collection:\n${getCollectionRoot()}?`,
    buttons: ['Import', 'Cancel'],
    defaultId: 0,
    cancelId: 1
  });

  if (confirm.response !== 0) {
    return;
  }

  try {
    if (watcher) {
      await watcher.close();
      watcher = null;
    }

    const report = await trackCollectionWork(notesService.importLogseqNotes(sourcePath));
    setupWatcher();
    emitNotesStateChanged('logseq-import');
    if (win && !win.isDestroyed()) {
      win.webContents.send('indexes-rebuilt');
    }

    await dialog.showMessageBox(win, {
      type: 'info',
      title: 'Logseq Import Complete',
      message: `Imported ${report.notesImported} notes and copied ${report.assetsCopied} assets.`,
      detail: report.notesSkipped.length > 0 || report.notesWithWarnings.length > 0
        ? `Skipped: ${report.notesSkipped.length}\nWarnings: ${report.notesWithWarnings.length}\nReport: ${path.join(getCollectionRoot(), 'imports', 'logseq-import-report.json')}`
        : `Report: ${path.join(getCollectionRoot(), 'imports', 'logseq-import-report.json')}`
    });
  } catch (error) {
    setupWatcher();
    dialog.showErrorBox('Logseq Import Failed', error.message || 'Import failed');
  }
}

async function handleFileAddOrChange(filePath, changeType, channel) {
  try {
    const result = await trackCollectionWork(notesService.handleExternalFileChange(filePath, changeType));
    if (result.updated && win && !win.isDestroyed()) {
      emitNotesStateChanged(channel, toNoteRel(filePath));
    }
  } catch (e) {
    // swallow
  }
}

ipcMain.handle('search', async (e, query) => {
  return await notesService.search(query);
});

ipcMain.handle('rebuild-indexes', async () => {
  return await runManagedRebuild('manual');
});

ipcMain.handle('get-diagnostics', async () => {
  const diagnostics = await notesService.getDiagnostics();
  return {
    ...diagnostics,
    appVersion: app.getVersion()
  };
});

ipcMain.handle('get-mcp-status', async () => {
  return getMcpServerStatus();
});

ipcMain.handle('start-mcp-server', async () => {
  return await startMcpServer();
});

ipcMain.handle('stop-mcp-server', async () => {
  return await stopMcpServer();
});

ipcMain.handle('reset-mcp-token', async () => {
  return await resetMcpToken();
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

ipcMain.handle('get-pdf-index-status', () => notesService.pdfAttachmentIndex?.statuses() || []);

ipcMain.handle('retry-pdf-indexing', () => {
  const index = notesService.pdfAttachmentIndex;
  if (index) void index.retry().catch(error => console.warn('PDF indexing retry failed:', error.message));
  return true;
});

ipcMain.handle('recognize-pdf-scans', () => {
  const index = notesService.pdfAttachmentIndex;
  if (index) void index.recognizeScans().catch(error => console.warn('PDF OCR failed:', error.message));
  return true;
});

ipcMain.handle('open-pdf-attachment', async (event, requestedPath, page) => {
  if (!Number.isInteger(page) || page < 1 || page > 500) throw new Error('Invalid PDF page reference');
  const { fullPath, relativePath } = resolvePathWithinRoot(getCollectionRoot(), requestedPath);
  if (!relativePath.replace(/\\/g, '/').startsWith('data/attachments/') || !/\.(pdf|png|jpe?g|webp|bmp)$/i.test(fullPath)) throw new Error('Choose an indexed attachment in this collection.');
  const root = await fs.promises.realpath(getCollectionRoot());
  const real = await fs.promises.realpath(fullPath);
  const relative = path.relative(root, real);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('PDF resolves outside the collection.');
  const owner = win;
  const viewer = new BrowserWindow({ width: 1000, height: 800, parent: owner, title: `${path.basename(fullPath)} — page ${page}`,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webviewTag: false,
      partition: `pdf-view-${require('crypto').randomUUID()}` } });
  viewer.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  viewer.webContents.on('will-navigate', event => event.preventDefault());
  const closeViewer = () => { if (!viewer.isDestroyed()) viewer.destroy(); };
  owner.once('closed', closeViewer);
  viewer.once('closed', () => owner.removeListener('closed', closeViewer));
  try { await viewer.loadURL(`${require('url').pathToFileURL(real).href}${/\.pdf$/i.test(real) ? `#page=${page}` : ''}`); }
  catch (error) { closeViewer(); throw error; }
  return true;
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
    const { fullPath: full, relativePath } = resolvePathWithinRoot(getCollectionRoot(), relPath);
    const normalizedRelative = relativePath.replace(/\\/g, '/');
    if (!normalizedRelative.startsWith('data/attachments/')) return false;
    const policy = classifyNativeOpenPath(full);
    if (policy.disposition === 'blocked') return false;
    if (policy.disposition === 'confirm') {
      const confirmation = await dialog.showMessageBox(win, {
        type: 'warning',
        buttons: ['Cancel', 'Open File'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        title: 'Open attachment?',
        message: `Open ${path.basename(full)} with another application?`,
        detail: `This file type (${policy.extension || 'no extension'}) is not recognized as a safe preview type.\n\n${full}`
      });
      if (confirmation.response !== 1) return false;
    }
    await shell.openPath(full);
    return true;
  } catch { return false; }
});

// Open a markdown relative file link from the current collection.
ipcMain.handle('open-linked-file', async (e, linkPath) => {
  try {
    if (typeof linkPath !== 'string' || !linkPath.trim()) {
      return { ok: false, error: 'empty-link' };
    }

    let rawPath = linkPath.trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(rawPath)) {
      return { ok: false, error: 'unsupported-protocol' };
    }

    rawPath = rawPath.split(/[?#]/, 1)[0];
    let decodedPath;
    try {
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      return { ok: false, error: 'invalid-link' };
    }

    if (!decodedPath || path.isAbsolute(decodedPath)) {
      return { ok: false, error: 'invalid-path' };
    }

    const { fullPath: full } = resolvePathWithinRoot(getCollectionRoot(), decodedPath);

    const stat = await fs.promises.stat(full).catch(() => null);
    if (!stat || !stat.isFile()) {
      return { ok: false, error: 'not-found' };
    }

    const policy = classifyNativeOpenPath(full);
    if (policy.disposition === 'blocked') {
      return { ok: false, error: 'blocked-file-type' };
    }
    if (policy.disposition === 'confirm') {
      const confirmation = await dialog.showMessageBox(win, {
        type: 'warning',
        buttons: ['Cancel', 'Open File'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        title: 'Open linked file?',
        message: `Open ${path.basename(full)} with another application?`,
        detail: `This file type (${policy.extension || 'no extension'}) is not recognized as a safe preview type.\n\n${full}`
      });
      if (confirmation.response !== 1) {
        return { ok: false, error: 'cancelled' };
      }
    }

    const shellError = await shell.openPath(full);
    if (shellError) {
      return { ok: false, error: shellError };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message || 'open-failed' };
  }
});

// Get workspace path for file:// URL construction
ipcMain.handle('get-workspace-path', async () => {
  return getCollectionRoot();
});

ipcMain.handle('resolve-attachment-media', async (e, relPath) => {
  try {
    return {
      ok: true,
      url: resolveNoteMedia(getCollectionRoot(), relPath).mediaUrl
    };
  } catch (error) {
    return { ok: false, error: error.message || 'blocked-local-media' };
  }
});

// ========== UI AUTOMATION HANDLERS FOR TESTING ==========

// Collection management handlers
ipcMain.handle('get-current-collection', async () => {
  return {
    path: getCollectionRoot(),
    recent: configManager.getRecentCollections()
  };
});

ipcMain.handle('get-index-health', async () => {
  return getIndexHealthState();
});

ipcMain.handle('open-collection', async (e, collectionPath) => {
  return { success: await openCollection(collectionPath) };
});

ipcMain.handle('validate-collection', async (e, collectionPath) => {
  return await configManager.validateCollection(collectionPath);
});

// Get current UI state
ipcMain.handle('ui-get-state', async () => {
  if (!win || win.isDestroyed()) return { error: 'Window not available' };
  
  try {
    const state = await win.webContents.executeJavaScript(`
      (function() {
        return {
          currentPath: window.currentPath || null,
          currentSlug: window.currentPath ? window.currentPath.split('/').pop().replace(/\\.md$/, '') : null,
          editorContent: window.editorBridge ? window.editorBridge.value : document.getElementById('editor').value,
          editorDisabled: window.editorBridge ? window.editorBridge.disabled : document.getElementById('editor').disabled,
          noteTitle: document.getElementById('noteTitle').textContent,
          paneMode: window.__paneMode || 'dual',
          editorPaneVisible: document.getElementById('editorPane') ? getComputedStyle(document.getElementById('editorPane')).display !== 'none' : false,
          previewPaneVisible: document.getElementById('previewPane') ? getComputedStyle(document.getElementById('previewPane')).display !== 'none' : false,
          attachButtonPresent: Boolean(document.getElementById('attachBtn')),
          autosaveStatus: document.getElementById('autosaveStatus').textContent,
          pendingExternalChange: window.pendingExternalChange || null,
          saveConflict: window.saveConflict || null,
          conflictModalOpen: Boolean(window.__conflictModalOpen),
          conflictModalTitle: document.getElementById('conflictModalTitle') ? document.getElementById('conflictModalTitle').textContent : '',
          conflictModalSummary: document.getElementById('conflictSummary') ? document.getElementById('conflictSummary').textContent : '',
          conflictEditorContent: document.getElementById('conflictEditorContent') ? document.getElementById('conflictEditorContent').textContent : '',
          conflictDiskContent: document.getElementById('conflictDiskContent') ? document.getElementById('conflictDiskContent').textContent : '',
          conflictBaseContent: document.getElementById('conflictBaseContent') ? document.getElementById('conflictBaseContent').textContent : '',
          noteHistoryModalOpen: Boolean(window.__noteHistoryModalOpen),
          noteHistoryRevisionCount: document.querySelectorAll('#historyList .history-entry').length,
          noteHistoryPreview: document.getElementById('historyPreviewContent') ? document.getElementById('historyPreviewContent').textContent : '',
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
    const serializedSlug = JSON.stringify(String(slug || ''));
    const result = await win.webContents.executeJavaScript(`
      (async function() {
        const requestedSlug = ${serializedSlug};
        if (typeof window.__loadNotesForTest === 'function') {
          await window.__loadNotesForTest();
        }
        const slugToPath = window.slugToPath || {};
        const path = slugToPath[requestedSlug];
        if (!path) return { error: 'Note not found: ' + requestedSlug };

        if (typeof window.__openNoteByPathForTest === 'function') {
          return await window.__openNoteByPathForTest(path);
        }
        
        // Find the button for this note and click it
        const buttons = Array.from(document.querySelectorAll('#noteList .note-open-btn'));
        const targetButton = buttons.find(btn => btn.dataset.slug === requestedSlug);
        if (targetButton) {
          targetButton.click();
          return { success: true, path: path };
        } else {
          return { error: 'Button not found for note: ' + requestedSlug };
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
    const serializedText = JSON.stringify(String(text ?? ''));
    const result = await win.webContents.executeJavaScript(`
      (function() {
        const editor = window.editorBridge || document.getElementById('editor');
        if (editor.disabled) return { error: 'Editor is disabled' };
        
        const originalContent = editor.value;
        const insertedText = ${serializedText};
        const newContent = ${append ? 'true' : 'false'} ? originalContent + insertedText : insertedText;
        
        editor.value = newContent;
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        
        return { 
          success: true, 
          originalLength: originalContent.length,
          newLength: newContent.length,
          addedText: insertedText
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
          let sawEditingState = false;
          
          // Check if autosave is already complete
          const checkComplete = () => {
            const status = document.getElementById('autosaveStatus').textContent;
            if (status === 'Editing...' || status === 'Saving...') {
              sawEditingState = true;
            }
            if (!window.dirty && (status === 'Saved' || (sawEditingState && status === 'Idle'))) {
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

// Open diagnostics from UI automation
ipcMain.handle('ui-click-debug-button', async () => {
  if (!win || win.isDestroyed()) return { error: 'Window not available' };
  
  try {
    const result = await win.webContents.executeJavaScript(`
      (function() {
        if (window.__openDiagnosticsModalForTest) {
          window.__openDiagnosticsModalForTest();
          return { success: true };
        }
        
        return { error: 'Diagnostics opener not found' };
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
