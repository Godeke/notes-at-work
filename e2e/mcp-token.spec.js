const path = require('path');
const { _electron: electron } = require('playwright');
const { test, expect } = require('./fixtures');

async function launch(appContext) {
  const executablePath = process.env.NOTES_AT_WORK_TEST_EXECUTABLE;
  const app = await electron.launch({
    ...(executablePath ? { executablePath } : {}),
    args: executablePath ? [] : [path.join(__dirname, '..')],
    env: {
      ...process.env,
      APPDATA: appContext.appDataRoot,
      LOCALAPPDATA: appContext.appDataRoot,
      NOTES_AT_WORK_CONFIG_PATH: appContext.configPath,
      NOTES_AT_WORK_MCP_PORT: '37991',
      NOTES_AT_WORK_CAPTURE_SHORTCUT: 'Control+Alt+Shift+F12'
    }
  });
  const page = await app.firstWindow();
  await page.waitForFunction(() => Object.keys(window.slugToPath || {}).length > 0);
  return { app, page };
}

const ping = (token) => fetch('http://127.0.0.1:37991/mcp', {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: {} })
}).then(response => response.status);

test('the MCP token survives an app restart and can be replaced', async ({ appContext }) => {
  let { app, page } = await launch(appContext);
  try {
    const first = await page.evaluate(() => window.api.startMcpServer());
    expect(await ping(first.authToken)).toBe(200);
    await app.close();

    ({ app, page } = await launch(appContext));
    await page.evaluate(() => window.api.startMcpServer());
    expect(await ping(first.authToken)).toBe(200);
    await page.evaluate(() => window.api.stopMcpServer());

    await app.evaluate(({ Menu }) => {
      const collection = Menu.getApplicationMenu().items.find(item => item.label === 'Collection');
      collection.submenu.items.find(item => item.label === 'Start / Stop MCP Server').click();
    });
    await expect(page.locator('#mcpConfigCode')).toContainText(first.authToken);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#mcpConfigNewTokenBtn').click();
    await expect(page.locator('#mcpConfigFeedback')).toHaveText('New token created. Update your MCP clients.');
    await expect(page.locator('#mcpConfigCode')).not.toContainText(first.authToken);
    expect(await ping(first.authToken)).toBe(401);
  } finally {
    await app.close();
  }
});
