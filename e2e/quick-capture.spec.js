const { test, expect } = require('./fixtures');
const fs = require('fs').promises;
const path = require('path');
const { _electron: electron } = require('playwright');
const { getForegroundWindow } = require('../src/foregroundWindow');
const { promisify } = require('util');
const execFile = promisify(require('child_process').execFile);

// Windows may reject foreground requests from the background test runner.
// Click only inside the test window, then restore the original pointer position.
async function activateTestWindow(handle) {
  const script = `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition '
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public class TestWindow {
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
}'
$target = [IntPtr]::new([long]${handle})
$point = [System.Drawing.Point]::new(80, 80)
if (![TestWindow]::ClientToScreen($target, [ref]$point)) { throw 'Test window unavailable' }
$original = [System.Windows.Forms.Cursor]::Position
try {
  [System.Windows.Forms.Cursor]::Position = $point
  $hit = [TestWindow]::WindowFromPoint([System.Windows.Forms.Cursor]::Position)
  if ([TestWindow]::GetAncestor($hit, 2) -ne $target) { throw 'Test window obscured' }
  [TestWindow]::mouse_event(6, 0, 0, 0, [UIntPtr]::Zero)
} finally { [System.Windows.Forms.Cursor]::Position = $original }`;
  await execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 10000 });
}

async function sendCaptureShortcut() {
  const script = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class CaptureKeys { [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra); }';
foreach ($captureKey in @(17,18,16,123)) { [CaptureKeys]::keybd_event([byte]$captureKey,0,0,[UIntPtr]::Zero) }
foreach ($captureKey in @(123,16,18,17)) { [CaptureKeys]::keybd_event([byte]$captureKey,0,2,[UIntPtr]::Zero) }`;
  await execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 10000 });
}

async function openCapture(page, electronApp) {
  await page.evaluate(() => window.api.openQuickCapture());
  const windows = electronApp.windows();
  for (const window of windows) {
    if (await window.evaluate(() => Boolean(window.captureApi)).catch(() => false)) return window;
  }
  throw new Error('Capture window not found');
}

async function waitForCaptureHidden(electronApp) {
  await expect.poll(() => electronApp.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find(candidate => candidate.webContents.getURL().endsWith('/capture.html'));
    return !window || !window.isVisible();
  })).toBe(true);
}

test('captures to Inbox, clears the saved draft, and returns to the main window', async ({ page, electronApp, readCollectionNote }) => {
  await electronApp.evaluate(({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/index.html'));
    main.show();
    main.focus();
  });
  await expect.poll(() => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/index.html')).isFocused())).toBe(true);
  const capture = await openCapture(page, electronApp);
  await expect(capture.locator('#content')).toBeFocused();
  await capture.locator('#content').fill('Capture text\n\n- [ ] Action');
  await capture.keyboard.press('Control+Enter');
  await expect.poll(async () => (await page.evaluate(() => window.api.listNotes())).notes.some(note => note.slug === 'inbox')).toBe(true);
  expect(await readCollectionNote('data/notes/inbox.md')).toContain('Capture text');
  await expect.poll(() => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/capture.html')).isVisible())).toBe(false);
  await expect.poll(() => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/index.html')).isFocused())).toBe(true);
  const reopened = await openCapture(page, electronApp);
  await expect(reopened.locator('#content')).toHaveValue('');
  await reopened.keyboard.press('Escape');
});

test('append captures preserve pending editor changes and survive cancellation', async ({ page, electronApp, createNote, readCollectionNote }) => {
  const note = await createNote('Append Target', 'Original');
  await page.evaluate(() => window.api.uiOpenNote('append-target'));
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Pending work');
  const capture = await openCapture(page, electronApp);
  await capture.locator('#target').selectOption(note.path);
  await capture.locator('#content').fill('Captured addition');
  await capture.keyboard.press('Escape');
  await waitForCaptureHidden(electronApp);
  const reopened = await openCapture(page, electronApp);
  await expect(reopened.locator('#content')).toHaveValue('Captured addition');
  await expect(reopened.locator('#target')).toHaveValue(note.path);
  await reopened.locator('#save').click();
  await expect.poll(async () => (await readCollectionNote(note.path)).includes('Captured addition')).toBe(true);
  expect(await readCollectionNote(note.path)).toContain('Pending work');
});

test('capture renderer exposes only its bridge and rejected saves retain the draft', async ({ page, electronApp }) => {
  const capture = await openCapture(page, electronApp);
  expect(await capture.evaluate(() => typeof window.api)).toBe('undefined');
  expect(await capture.evaluate(() => typeof window.require)).toBe('undefined');
  await capture.locator('#save').click();
  await expect(capture.locator('#status')).toContainText('Enter some Markdown');
  await capture.locator('#content').fill('Retained draft');
  await expect(capture.locator('#content')).toHaveValue('Retained draft');
  expect(await electronApp.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+Shift+F12'))).toBe(true);
  await capture.keyboard.press('Escape');
});

test('a deleted draft destination is retained until the user chooses another note', async ({ page, electronApp, createNote }) => {
  const note = await createNote('Temporary Destination', 'Original');
  const capture = await openCapture(page, electronApp);
  await capture.locator('#target').selectOption(note.path);
  await capture.locator('#content').fill('Keep my destination');
  await capture.keyboard.press('Escape');
  await waitForCaptureHidden(electronApp);
  await page.evaluate(notePath => window.api.deleteNote(notePath), note.path);
  const reopened = await openCapture(page, electronApp);
  await expect(reopened.locator('#content')).toHaveValue('Keep my destination');
  await expect(reopened.locator('#target')).toHaveValue(note.path);
  await expect(reopened.locator('#status')).toContainText('destination is unavailable');
  await reopened.locator('#target').selectOption('');
  await reopened.locator('#save').click();
  await expect.poll(async () => (await page.evaluate(() => window.api.listNotes())).notes.some(item => item.slug === 'inbox')).toBe(true);
});

for (const nativeShortcut of [false, true]) {
test(nativeShortcut ? 'Windows global shortcut opens capture from another application and returns focus' : 'capture returns focus to a separate application', async ({ page, electronApp, appContext }) => {
  test.skip(process.platform !== 'win32', 'Native focus restoration is implemented for Windows.');
  test.skip(nativeShortcut && process.env.NOTES_AT_WORK_TEST_NATIVE_KEYS !== '1', 'Requires an interactive Windows desktop; enable NOTES_AT_WORK_TEST_NATIVE_KEYS=1.');
  test.setTimeout(45000);
  const entry = path.join(appContext.root, 'previous-app.js');
  await fs.writeFile(entry, `const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const window = new BrowserWindow({ width: 400, height: 300 });
  await window.loadURL('data:text/html,<title>Previous application</title><p>Previous application</p>');
  window.focus();
});
app.on('window-all-closed', () => app.quit());`, 'utf8');
  const previous = await electron.launch({ args: [entry], env: { ...process.env, APPDATA: path.join(appContext.root, 'previous-profile') } });
  try {
    await previous.firstWindow();
    await previous.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus());
    await expect.poll(() => previous.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused())).toBe(true);
    let capture;
    let nativeHandle;
    if (nativeShortcut) {
      expect(await electronApp.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+Shift+F12'))).toBe(true);
      nativeHandle = await previous.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readBigUInt64LE().toString());
      // Electron can report focus while another process owns the Windows foreground.
      await previous.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setAlwaysOnTop(true));
      try {
        await activateTestWindow(nativeHandle);
      } finally {
        await previous.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setAlwaysOnTop(false));
      }
      await expect.poll(() => getForegroundWindow()).toBe(nativeHandle);
      await sendCaptureShortcut();
      await expect.poll(() => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some(window => window.webContents.getURL().endsWith('/capture.html') && window.isVisible()))).toBe(true);
      capture = electronApp.windows().find(window => window.url().endsWith('/capture.html'));
    } else capture = await openCapture(page, electronApp);
    expect(capture).toBeTruthy();
    await expect(capture.locator('#content')).toBeFocused();
    await capture.locator('#content').fill('From another application');
    await capture.locator('#save').click();
    await waitForCaptureHidden(electronApp);
    await expect.poll(() => previous.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused())).toBe(true);
    if (nativeShortcut) await expect.poll(() => getForegroundWindow()).toBe(nativeHandle);
  } finally { await previous.close(); }
});
}

test('collection switching rejects a pending capture and retains its draft', async ({ page, electronApp, appContext }) => {
  const other = path.join(appContext.root, 'other-collection');
  await fs.mkdir(path.join(other, 'data', 'notes'), { recursive: true });
  await fs.writeFile(path.join(other, 'data', 'notes', 'home.md'), '---\ntitle: Home\n---\n# Other collection', 'utf8');
  const capture = await openCapture(page, electronApp);
  await capture.locator('#content').fill('Original collection draft');
  await page.evaluate(collection => window.api.openCollection(collection), other);
  await capture.locator('#save').click();
  await expect(capture.locator('#status')).toContainText('collection changed');
  await expect(capture.locator('#content')).toHaveValue('Original collection draft');
  expect(await fs.access(path.join(other, 'data', 'notes', 'inbox.md')).then(() => true, () => false)).toBe(false);
  await capture.keyboard.press('Escape');
  await waitForCaptureHidden(electronApp);
  await page.evaluate(collection => window.api.openCollection(collection), appContext.collectionRoot);
  const reopened = await openCapture(page, electronApp);
  await expect(reopened.locator('#content')).toHaveValue('Original collection draft');
  await reopened.keyboard.press('Escape');
});
