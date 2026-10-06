const { test, expect } = require('./fixtures');

test('heading picker filters sections and navigates without changing Markdown', async ({ page, createNote, readCollectionNote }) => {
  const body = '# Start\n\n```md\n# Hidden\n```\n\n## Destination\n\nDetails.\n';
  const note = await createNote('Heading Navigation', body);
  const savedBefore = await readCollectionNote(note.path);
  await page.evaluate(() => window.api.uiOpenNote('heading-navigation'));
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill('Jump to Heading');
  await page.keyboard.press('Enter');
  await expect(page.locator('#commandPaletteResults .search-result-item')).toHaveCount(2);
  await page.locator('#commandPaletteInput').fill('destination');
  await expect(page.locator('#commandPaletteResults .search-result-item')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('#commandPaletteModal')).toBeHidden();
  await expect.poll(() => page.evaluate(() => {
    const editor = document.getElementById('editor');
    return editor.selectionStart === editor.value.indexOf('## Destination');
  })).toBe(true);
  expect(await readCollectionNote(note.path)).toBe(savedBefore);
});

test('empty heading results and Escape return to ordinary commands', async ({ page, createNote }) => {
  await createNote('No Headings', 'Plain text.');
  await page.evaluate(() => window.api.uiOpenNote('no-headings'));
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill('Jump to Heading');
  await page.keyboard.press('Enter');
  await expect(page.locator('#commandPaletteResults')).toContainText('This note has no headings.');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+p');
  await expect(page.locator('#commandPaletteResults')).toContainText('New Note');
});
