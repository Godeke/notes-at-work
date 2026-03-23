const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

console.log('STARTUP: Main process starting...');

// Basic logging to see if we're getting anywhere
const debugLog = (msg) => {
  console.log(`DEBUG: ${msg}`);
  try {
    fs.appendFileSync(path.join(__dirname, 'debug.log'), `${new Date().toISOString()} - ${msg}\\n`);
  } catch (e) {
    console.error('Failed to write debug log:', e);
  }
};

debugLog('App startup beginning');

let mainWindow;

async function createMainWindow() {
  debugLog('Creating main window...');
  
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      enableRemoteModule: false,
      preload: path.join(__dirname, '..', 'preload.js')
    }
  });

  debugLog('Main window created, loading renderer...');
  
  await mainWindow.loadFile('renderer/index.html');
  
  debugLog('Renderer loaded');
  
  mainWindow.once('ready-to-show', () => {
    debugLog('Window ready to show');
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    debugLog('Window closed');
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  debugLog('Electron app ready');
  createMainWindow();
});

app.on('window-all-closed', () => {
  debugLog('All windows closed');
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  debugLog('App activated');
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow();
  }
});

// Simple test handler
ipcMain.handle('test-connection', async () => {
  debugLog('Test connection called');
  return { status: 'ok', message: 'Connection working' };
});

debugLog('Main process setup complete');
