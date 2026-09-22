const fs = require('fs').promises;
const path = require('path');
const { test, expect } = require('./fixtures');

test('collection load reports validity in the status area without an informational dialog', async ({ page, electronApp, appContext }) => {
  await electronApp.evaluate(({ dialog }) => {
    global.collectionDialogs = [];
    dialog.showMessageBox = async (...args) => {
      global.collectionDialogs.push(args[args.length - 1]);
      return { response: 1 };
    };
  });
  await page.evaluate(collection => window.api.openCollection(collection), appContext.collectionRoot);
  await expect(page.locator('#autosaveStatus')).toHaveText('Valid collection with 2 notes');
  expect(await electronApp.evaluate(() => global.collectionDialogs)).toEqual([]);

  await page.locator('#editor .cm-content').fill('Changed after loading the collection');
  await expect(page.locator('#autosaveStatus')).toHaveText('Editing...');
  await expect(page.locator('#autosaveStatus')).toHaveText('Saved');

  const emptyCollection = path.join(appContext.root, 'empty-collection');
  await fs.mkdir(emptyCollection);
  await page.evaluate(collection => window.api.openCollection(collection), emptyCollection);
  const dialogs = await electronApp.evaluate(() => global.collectionDialogs);
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0].buttons).toEqual(['Initialize Collection', 'Cancel']);
  const current = await page.evaluate(() => window.api.getCurrentCollection());
  expect(current.path).toBe(appContext.collectionRoot);
});

test('debug tools are available in Help instead of View', async ({ electronApp, page }) => {
  await expect(page.locator('#editor')).toBeVisible();
  const menus = await electronApp.evaluate(({ Menu }) => Object.fromEntries(
    Menu.getApplicationMenu().items.filter(item => ['Help', 'View'].includes(item.label)).map(item => [
      item.label, item.submenu.items.map(child => ({ label: child.label, role: child.role, accelerator: child.accelerator }))
    ])
  ));
  expect(menus.Help.some(item => item.role === 'toggledevtools')).toBe(true);
  expect(menus.Help).toContainEqual(expect.objectContaining({ label: 'Toggle Debug Log', accelerator: 'CmdOrCtrl+D' }));
  expect(menus.View.some(item => item.role === 'toggledevtools' || item.label === 'Toggle Debug Log')).toBe(false);
});
