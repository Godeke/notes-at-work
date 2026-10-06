const { test, expect } = require('./fixtures');

async function command(page, title) {
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill(title);
  await page.keyboard.press('Enter');
}

test('inserts a Markdown template with variables, preserves its source, and supports undo', async ({ page, createNote, readCollectionNote }) => {
  const template = await createNote('Template: Meeting', '# {{title}}\n\n{{date}} {{time}}\n\n- [ ] Follow up');
  const sourceBefore = await readCollectionNote(template.path);
  await createNote('Weekly Review', 'Original');
  await page.evaluate(() => window.api.uiOpenNote('weekly-review'));
  const before = await page.evaluate(() => document.getElementById('editor').value);
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+End');
  await command(page, 'Insert Template');
  await expect(page.locator('#commandPaletteResults')).toContainText('Meeting');
  await page.locator('#commandPaletteInput').fill('Meeting');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').value)).toContain('# Weekly Review');
  const inserted = await page.evaluate(() => document.getElementById('editor').value);
  expect(inserted).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
  expect(inserted).not.toContain('{{date}}');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').value)).toBe(before);
  expect(await readCollectionNote(template.path)).toBe(sourceBefore);
});

test('saves current Markdown as an editable reusable template', async ({ page, createNote }) => {
  await createNote('Checklist', '# {{title}}\n\n- [ ] Action');
  await page.evaluate(() => window.api.uiOpenNote('checklist'));
  await command(page, 'Save Note as Template');
  await expect.poll(() => page.evaluate(async () => {
    const response = await window.api.listNotes();
    const notes = Array.isArray(response) ? response : response.notes;
    return notes.some(note => note.title === 'Template: Checklist');
  })).toBe(true);
  await command(page, 'Insert Template');
  await expect(page.locator('#commandPaletteResults')).toContainText('Checklist');
  await page.keyboard.press('Escape');
  await expect(page.locator('#noteTitle')).toHaveText('Checklist');
});

test('template insertion replaces selected text and persists through autosave', async ({ page, createNote, readCollectionNote }) => {
  await createNote('Template: Replacement', 'New {{title}}');
  const target = await createNote('Target', 'Replace me');
  await page.evaluate(() => window.api.uiOpenNote('target'));
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+a');
  await command(page, 'Insert Template');
  await page.locator('#commandPaletteInput').fill('Replacement');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').value.trim())).toBe('New Target');
  await expect.poll(async () => (await readCollectionNote(target.path)).includes('New Target')).toBe(true);
  expect(await readCollectionNote(target.path)).not.toContain('Replace me');
});

test('template picker explains empty collections and supports cancellation', async ({ page }) => {
  await command(page, 'Insert Template');
  await expect(page.locator('#commandPaletteResults')).toContainText('No templates.');
  await page.locator('#commandPaletteInput').fill('missing');
  await expect(page.locator('#commandPaletteResults')).toContainText('No templates match.');
  await page.keyboard.press('Escape');
  await command(page, 'Insert Template');
  await expect(page.locator('#commandPaletteResults')).toContainText('No templates.');
});
