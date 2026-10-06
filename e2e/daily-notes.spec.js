const { test, expect } = require('./fixtures');

async function command(page, title) {
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill(title);
  await page.keyboard.press('Enter');
}

test('Open Today uses a template, saves pending edits, and reuses the same daily note', async ({ page, createNote, readCollectionNote }) => {
  await createNote('Template: Daily Note', '# {{title}}\n\nDaily checklist\n- [ ] Action');
  const source = await createNote('Pending Source', 'Original');
  await page.evaluate(() => window.api.uiOpenNote('pending-source'));
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Pending edit');
  await command(page, 'Open Today');
  await expect(page.locator('#noteTitle')).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
  await expect(page.locator('#editor')).toContainText('Daily checklist');
  expect(await readCollectionNote(source.path)).toContain('Pending edit');
  const title = await page.locator('#noteTitle').textContent();
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Keep this');
  await command(page, 'Open Today');
  await expect(page.locator('#noteTitle')).toHaveText(title);
  await expect(page.locator('#editor')).toContainText('Keep this');
  expect((await page.evaluate(() => window.api.listNotes())).notes.filter(note => note.title === title)).toHaveLength(1);
});

test('Insert Timestamp replaces selection and supports undo', async ({ page }) => {
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+a');
  const before = await page.evaluate(() => document.getElementById('editor').value);
  await command(page, 'Insert Timestamp');
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').value)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').value)).toBe(before);
});
