const { test, expect } = require('./fixtures');

async function clickMenu(electronApp, menu, label) {
  await electronApp.evaluate(({ Menu }, { menu, label }) => {
    const parent = Menu.getApplicationMenu().items.find(item => item.label === menu);
    const item = parent.submenu.items.find(item => item.label === label);
    if (!item) throw new Error(`Missing menu item: ${menu} > ${label}`);
    item.click();
  }, { menu, label });
}

test('native menus expose navigation and the Manual', async ({ electronApp, page }) => {
  await clickMenu(electronApp, 'Help', 'Manual');
  await expect(page.locator('#markdownReferenceModal')).toBeVisible();
  await expect(page.locator('#markdownReferenceModal .app-modal-title')).toHaveText('Manual');
  await page.locator('#markdownReferenceCloseBtn').click();
  await clickMenu(electronApp, 'Navigate', 'Search Notes...');
  await expect(page.locator('#searchModal')).toBeVisible();
  await page.keyboard.press('Escape');
  await clickMenu(electronApp, 'Navigate', 'Command Palette...');
  await page.locator('#commandPaletteInput').fill('manual');
  await expect(page.locator('#commandPaletteResults .search-result-item').first()).toContainText('Open Manual');
  await page.keyboard.press('Enter');
  await expect(page.locator('#markdownReferenceModal')).toBeVisible();
  await page.locator('#markdownReferenceCloseBtn').click();
  await clickMenu(electronApp, 'Navigate', 'Incomplete Tasks');
  await expect.poll(() => page.evaluate(() => window.currentPath)).toBe('__virtual__/incomplete-tasks.md');
  await clickMenu(electronApp, 'Navigate', 'Home');
  await expect.poll(() => page.evaluate(() => window.currentPath)).toMatch(/home\.md$/);
});

test('native View actions share palette preferences', async ({ electronApp, page }) => {
  const collection = await page.evaluate(() => window.api.getCurrentCollection());
  for (const [label, key] of [
    ['Toggle Word Wrap', 'notesAtWorkEditorWrapByCollection'],
    ['Toggle Line Numbers', 'notesAtWorkEditorLineNumbersByCollection'],
    ['Toggle Sidebar', 'notesAtWorkSidebarCollapsedByCollection']
  ]) {
    const read = () => page.evaluate(({ key, collection }) => Boolean(JSON.parse(localStorage.getItem(key) || '{}')[collection]), { key, collection: collection.path });
    await clickMenu(electronApp, 'View', label);
    const first = await read();
    expect(typeof first).toBe('boolean');
    await clickMenu(electronApp, 'View', label);
    await expect.poll(read).toBe(!first);
  }
});


test('native menus control panes and the localhost MCP server', async ({ electronApp, page }) => {
  for (const [label, mode] of [['Editor Only', 'source'], ['Preview Only', 'preview'], ['Editor and Preview', 'dual']]) {
    await electronApp.evaluate(({ Menu }, label) => {
      const view = Menu.getApplicationMenu().items.find(item => item.label === 'View');
      const panes = view.submenu.items.find(item => item.label === 'Note Panes');
      panes.submenu.items.find(item => item.label === label).click();
    }, label);
    await expect.poll(() => page.evaluate(() => window.__paneMode)).toBe(mode);
  }
  await clickMenu(electronApp, 'Collection', 'Start / Stop MCP Server');
  await expect.poll(() => page.evaluate(async () => (await window.api.getMcpStatus()).running)).toBe(true);
  await clickMenu(electronApp, 'Collection', 'Start / Stop MCP Server');
  await expect.poll(() => page.evaluate(async () => (await window.api.getMcpStatus()).running)).toBe(false);
});

