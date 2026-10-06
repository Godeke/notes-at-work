const { test, expect } = require('./fixtures');
const fs = require('fs').promises;

test('search filters restrict ranked and filter-only results and preserve keyboard opening', async ({ page, createNote }) => {
  await createNote('Project Alpha', 'Delivery deadline\n- [ ] Follow up');
  await createNote('Project Beta', 'Delivery deadline\n- [x] Done');
  await page.keyboard.press('Control+k');
  await page.locator('#globalSearchInput').fill('deadline title:alpha task:incomplete');
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
  await expect(page.locator('#globalSearchResults')).toContainText('Project Alpha');
  await page.locator('#globalSearchInput').fill('task:complete');
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
  await expect(page.locator('#globalSearchResults')).toContainText('Project Beta');
  await page.keyboard.press('Enter');
  await expect(page.locator('#noteTitle')).toHaveText('Project Beta');
});

test('invalid filters show actionable errors and recover on correction', async ({ page, createNote }) => {
  await createNote('Filter Recovery', 'Text');
  await page.keyboard.press('Control+k');
  await page.locator('#globalSearchInput').fill('created:2026-02-30');
  await expect(page.locator('#globalSearchResults')).toContainText('valid YYYY-MM-DD');
  await page.locator('#globalSearchInput').fill('title:"Filter Recovery"');
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
});

test('tag and local date filters use indexed frontmatter metadata', async ({ page, createNote }) => {
  const note = await createNote('Tagged Project', 'Reference text');
  const raw = await fs.readFile(note.absolutePath, 'utf8');
  await fs.writeFile(note.absolutePath, raw.replace(/^---\n/, '---\ntags: [work, team/alpha]\n'));
  await page.evaluate(() => window.api.rebuildIndexes());
  await expect.poll(async () => (await page.evaluate(() => window.api.search('tag:work title:Tagged'))).results.length).toBe(1);
  const date = await page.evaluate(() => window.NoteTemplates.expandTemplate('{{date}}', ''));
  await page.keyboard.press('Control+k');
  await page.locator('#globalSearchInput').fill(`tag:work created:${date} updated-after:${date} updated-before:${date}`);
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
  await expect(page.locator('#globalSearchResults')).toContainText('Tagged Project');
  await page.locator('#globalSearchInput').fill('tag:wor');
  await expect(page.locator('#globalSearchResults')).toContainText('No notes match.');
});
