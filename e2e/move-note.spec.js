const fs = require('fs').promises;
const path = require('path');
const { test, expect } = require('./fixtures');

async function registerDestination(page, appContext, duplicate = false) {
  const destination = path.join(appContext.root, 'project-collection');
  await fs.mkdir(path.join(destination, 'data/notes'), { recursive: true });
  await fs.writeFile(path.join(destination, 'data/notes/home.md'), '---\ntitle: Home\n---\nDestination home');
  if (duplicate) await fs.writeFile(path.join(destination, 'data/notes/move-me.md'), 'Destination original');
  await page.evaluate(folder => window.api.openCollection(folder), destination);
  await expect(page.locator('#autosaveStatus')).toContainText('Valid collection');
  await expect.poll(async () => (await page.evaluate(() => window.api.getCurrentCollection())).path).toBe(destination);
  await page.evaluate(folder => window.api.openCollection(folder), appContext.collectionRoot);
  await expect(page.locator('#autosaveStatus')).toHaveText('Valid collection with 2 notes');
  await expect(page.locator('#editor .cm-content')).toContainText('[[wsl2-and-kubernetes-script]]');
  return destination;
}

async function clickMove(electronApp, destination) {
  return electronApp.evaluate(({ Menu }, folder) => {
    const menu = Menu.getApplicationMenu().getMenuItemById('move-note-to-collection');
    const labels = menu.submenu.items.map(item => item.label);
    const item = menu.submenu.items.find(item => item.label.includes(folder));
    if (!item) throw new Error('Destination missing from menu');
    item.click();
    return labels;
  }, destination);
}

test('moves the current note through the collection menu with pending edits, attachments and history', async ({ page, electronApp, appContext, createNote }) => {
  const destination = await registerDestination(page, appContext);
  const created = await createNote('Move Me', 'Original note');
  const attachmentDir = path.join(appContext.attachmentsDir, 'move-me');
  await fs.mkdir(attachmentDir, { recursive: true });
  await fs.writeFile(path.join(attachmentDir, 'example.txt'), 'Attachment contents');
  await page.evaluate(() => window.api.uiOpenNote('move-me'));
  await page.locator('#editor .cm-content').fill('Unsaved move text [attachment](data/attachments/move-me/example.txt)');
  const labels = await clickMove(electronApp, destination);
  expect(labels.some(label => label.includes(appContext.collectionRoot))).toBe(false);
  await expect(page.locator('#autosaveStatus')).toHaveText('Note moved to project-collection');
  const moved = await fs.readFile(path.join(destination, 'data/notes/move-me.md'), 'utf8');
  expect(moved).toContain('Unsaved move text');
  await expect(fs.access(created.absolutePath)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await fs.readFile(path.join(destination, 'data/attachments/move-me/example.txt'), 'utf8')).toBe('Attachment contents');
  const manifest = JSON.parse(await fs.readFile(path.join(destination, 'data/history/data/notes/move-me/manifest.json'), 'utf8'));
  expect(manifest.revisions.length).toBeGreaterThan(0);
  expect((await page.evaluate(() => window.api.getCurrentCollection())).path).toBe(appContext.collectionRoot);
  const notes = await page.evaluate(() => window.api.listNotes());
  expect(notes.notes.some(note => note.slug === 'move-me')).toBe(false);
});

test('a destination collision keeps the original note and displays an actionable error', async ({ page, electronApp, appContext, createNote }) => {
  const destination = await registerDestination(page, appContext, true);
  const created = await createNote('Move Me', 'Source original');
  await page.evaluate(() => window.api.uiOpenNote('move-me'));
  await expect(page.locator('#editor .cm-content')).toHaveText('Source original');
  await clickMove(electronApp, destination);
  await expect(page.locator('#autosaveStatus')).toContainText('already contains');
  expect(await fs.readFile(created.absolutePath, 'utf8')).toContain('Source original');
  expect(await fs.readFile(path.join(destination, 'data/notes/move-me.md'), 'utf8')).toBe('Destination original');
  await expect(page.locator('#editor .cm-content')).toBeEditable();
});

test('move menu explains when no other collection is known', async ({ page, electronApp }) => {
  await expect(page.locator('#editor')).toBeVisible();
  const items = await electronApp.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById('move-note-to-collection').submenu.items.map(item => ({ label: item.label, enabled: item.enabled }))
  );
  expect(items).toEqual([{ label: 'No other known collections', enabled: false }]);
});
