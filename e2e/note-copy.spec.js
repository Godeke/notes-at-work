const { test, expect } = require('./fixtures');

async function command(page, title) {
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill(title);
  await page.keyboard.press('Enter');
}

test('formatted copy uses current unsaved Markdown and preserves the note', async ({ page, electronApp, createNote, readCollectionNote }) => {
  const note = await createNote('Share Note', '# Heading\n\n**Bold**\n\n- Item\n\n```js\nconst a = 1;\nconst b = 2;\n```');
  await page.evaluate(() => window.api.uiOpenNote('share-note'));
  const original = await readCollectionNote(note.path);
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n\nUnsaved addition');
  const current = await page.evaluate(() => document.getElementById('editor').value);
  await command(page, 'Copy Note as Formatted Text');
  await expect.poll(() => electronApp.evaluate(({ clipboard }) => clipboard.readHTML())).toContain('<h1>Heading</h1>');
  const clipboard = await electronApp.evaluate(({ clipboard }) => ({ html: clipboard.readHTML(), text: clipboard.readText() }));
  expect(clipboard.html).toContain('<strong>Bold</strong>');
  expect(clipboard.html).toContain('<ul>');
  expect(clipboard.html).toContain('const a = 1;\nconst b = 2;');
  expect(clipboard.html).toContain('Unsaved addition');
  expect(clipboard.text).toBe(current);
  expect(await page.evaluate(() => document.getElementById('editor').value)).toBe(current);
  // Copy does not force a save; autosave may independently have completed.
  const saved = await readCollectionNote(note.path);
  expect(saved === original || saved.includes('Unsaved addition')).toBe(true);
});

test('Markdown copy includes only the body and works in preview-only mode', async ({ page, electronApp, createNote }) => {
  await createNote('Markdown Share', '# Heading\n\n[[Other Note]]\n\n- [ ] Task');
  await page.evaluate(() => window.api.uiOpenNote('markdown-share'));
  const current = await page.evaluate(() => {
    window.__setPaneModeForTest('preview');
    return document.getElementById('editor').value;
  });
  await command(page, 'Copy Note as Markdown');
  await expect.poll(() => electronApp.evaluate(({ clipboard }) => clipboard.readText())).toBe(current);
  expect(await electronApp.evaluate(({ clipboard }) => clipboard.readText())).not.toContain('created_at:');
  expect(await page.evaluate(() => window.__paneMode)).toBe('preview');
});
