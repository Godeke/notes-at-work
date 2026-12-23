const fs = require('fs').promises;
const http = require('http');
const path = require('path');
const { _electron: electron } = require('playwright');
const { test, expect } = require('./fixtures');

const LABEL = 'Check for Updates at Startup';

test('offers new versions, remembers a skipped one and can be turned off', async ({ appContext }) => {
  let latest = 'v99.0.0';
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests += 1;
    // Leaves time to replace the native dialog before the startup check ends.
    setTimeout(() => res.end(JSON.stringify({ tag_name: latest })), 2500);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const executablePath = process.env.NOTES_AT_WORK_TEST_EXECUTABLE;
  const launch = async (response) => {
    const app = await electron.launch({
      ...(executablePath ? { executablePath } : {}),
      args: executablePath ? [] : [path.join(__dirname, '..')],
      env: {
        ...process.env,
        APPDATA: appContext.appDataRoot,
        LOCALAPPDATA: appContext.appDataRoot,
        NOTES_AT_WORK_CONFIG_PATH: appContext.configPath,
        NOTES_AT_WORK_UPDATE_URL: `http://127.0.0.1:${server.address().port}/`,
        NOTES_AT_WORK_CAPTURE_SHORTCUT: 'Control+Alt+Shift+F12'
      }
    });
    await app.evaluate(({ dialog, shell }, response) => {
      global.updateMessages = [];
      global.openedUrls = [];
      dialog.showMessageBox = async (_, options) => { global.updateMessages.push(options.message); return { response }; };
      shell.openExternal = async (url) => { global.openedUrls.push(url); };
    }, response);
    const page = await app.firstWindow();
    await page.waitForFunction(() => Object.keys(window.slugToPath || {}).length > 0);
    return app;
  };
  const messages = app => app.evaluate(() => global.updateMessages);
  const clickHelp = (app, label) => app.evaluate(({ Menu }, label) => {
    Menu.getApplicationMenu().items.find(item => item.label === 'Help').submenu.items.find(item => item.label === label).click();
  }, label);
  const readConfig = async () => JSON.parse(await fs.readFile(appContext.configPath, 'utf8'));

  let app;
  try {
    app = await launch(0);
    await expect.poll(() => app.evaluate(() => global.openedUrls)).toEqual(['https://github.com/Godeke/notes-at-work/releases/tag/v99.0.0']);
    await app.close();

    app = await launch(2);
    await expect.poll(async () => (await readConfig()).skippedUpdateVersion).toBe('99.0.0');
    await app.close();

    app = await launch(1);
    await expect.poll(() => requests).toBe(3);
    latest = 'v0.0.1';
    await clickHelp(app, 'Check for Updates...');
    await expect.poll(() => messages(app)).toEqual([expect.stringContaining('is up to date')]);
    await clickHelp(app, LABEL);
    await expect.poll(async () => (await readConfig()).checkForUpdates).toBe(false);
    expect((await readConfig()).currentCollection).toBe(appContext.collectionRoot);
    await app.close();

    app = await launch(1);
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(requests).toBe(4);
  } finally {
    await app?.close();
    server.close();
  }
});
