const fs = require('fs').promises;
const path = require('path');
const { spawn } = require('child_process');
const { _electron: electron } = require('playwright');
const { test, expect } = require('./fixtures');

function launchOptions(context) {
  const executablePath = process.env.NOTES_AT_WORK_TEST_EXECUTABLE || require('electron');
  return {
    executablePath,
    args: process.env.NOTES_AT_WORK_TEST_EXECUTABLE ? [] : [path.join(__dirname, '..')],
    env: {
      ...process.env,
      APPDATA: context.appDataRoot,
      LOCALAPPDATA: context.appDataRoot,
      NOTES_AT_WORK_CONFIG_PATH: context.configPath,
      NOTES_AT_WORK_CAPTURE_SHORTCUT: 'Control+Alt+Shift+F12'
    }
  };
}

async function relaunch(context, app) {
  const { executablePath, args, env } = launchOptions(context);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
  const duplicate = spawn(executablePath, args, { env, stdio: 'ignore' });
  try {
    await expect.poll(() => duplicate.exitCode).toBe(0);
    await expect.poll(() => app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false);
  } finally {
    if (duplicate.exitCode === null) duplicate.kill();
  }
}

test('icon relaunch restores the existing collection window', async ({ page, appContext, electronApp }) => {
  await relaunch(appContext, electronApp);
  await expect(page.locator('#noteTitle')).toHaveText('Home');
});

test('independent windows exclude duplicate switches and moves and take over launches', async ({ appContext }) => {
  test.setTimeout(60000);
  const other = path.join(appContext.root, 'second');
  await fs.mkdir(path.join(other, 'data', 'notes'), { recursive: true });
  await fs.writeFile(path.join(other, 'data', 'notes', 'home.md'), '---\ntitle: Home\n---\nSecond folder');
  const options = launchOptions(appContext);
  options.env.NOTES_AT_WORK_OPEN_COLLECTION = other;
  const electronApp = await electron.launch(launchOptions(appContext));
  let second;
  let closed = false;
  electronApp.once('close', () => { closed = true; });
  try {
    const page = await electronApp.firstWindow();
    await expect(page.locator('#noteTitle')).toHaveText('Home');
    second = await electron.launch(options);
    const otherPage = await second.firstWindow();
    await expect(otherPage.locator('#editor .cm-content')).toContainText('Second folder');
    await second.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
    // Exercise the actual menu and its detached Electron child. Selecting an
    // owned collection must route to the second process and leave ours alone.
    await electronApp.evaluate(({ Menu, dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
      Menu.getApplicationMenu().getMenuItemById('open-collection-new-window').click();
    }, other);
    await expect.poll(() => second.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false);

    await second.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
    const result = await page.evaluate(folder => window.api.openCollection(folder), other);
    expect(result.success).toBe(false);
    await expect.poll(() => second.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false);
    expect((await page.evaluate(() => window.api.getCurrentCollection())).path).toBe(appContext.collectionRoot);
    const alias = await page.evaluate(folder => window.api.openCollection(folder), path.join(other, 'data'));
    expect(alias.success).toBe(false);
    const sourceFile = path.join(other, 'data', 'notes', 'home.md');
    const original = await fs.readFile(sourceFile, 'utf8');
    await second.evaluate(({ Menu }, folder) => {
      const moves = Menu.getApplicationMenu().getMenuItemById('move-note-to-collection');
      moves.submenu.items.find(item => item.label.includes(folder)).click();
    }, appContext.collectionRoot);
    await expect(otherPage.locator('#autosaveStatus')).toContainText('Close the destination collection');
    expect(await fs.readFile(sourceFile, 'utf8')).toBe(original);
    await expect(page.locator('#editor .cm-content')).toContainText('[[wsl2-and-kubernetes-script]]');
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await expect.poll(() => closed).toBe(true);
    await relaunch(appContext, second);
    await otherPage.evaluate(folder => window.api.openCollection(folder), appContext.collectionRoot);
    await expect(otherPage.locator('#editor .cm-content')).toContainText('[[wsl2-and-kubernetes-script]]');
  } finally {
    await second?.close();
    if (!closed) await electronApp.close();
  }
});
