const { test, expect } = require('./fixtures');

test('saved searches persist, reopen fresh results, edit and delete', async ({ page, createNote }) => {
  await createNote('Project Alpha', 'Reference');
  await page.keyboard.press('Control+k');
  await page.locator('#globalSearchInput').fill('title:alpha');
  await page.locator('#saveSearchBtn').click();
  await page.locator('#savedSearchName').fill('Alpha project');
  await page.locator('#savedSearchName').press('Enter');
  await expect(page.locator('#savedSearchForm')).toBeHidden();
  await expect(page.locator('#savedSearchSelect option')).toHaveCount(2);
  const id = await page.locator('#savedSearchSelect').inputValue();
  await page.keyboard.press('Escape');
  await createNote('Alpha Follow Up', 'New material');
  await page.reload();
  await page.waitForFunction(() => Boolean(window.api));
  await page.keyboard.press('Control+k');
  await page.locator('#savedSearchSelect').selectOption(id);
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(2);
  await page.locator('#editSearchBtn').click();
  await page.locator('#savedSearchName').fill('Follow ups');
  await page.locator('#savedSearchQuery').fill('title:"Follow Up"');
  await page.locator('#confirmSaveSearchBtn').click();
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
  await expect(page.locator('#savedSearchSelect')).toHaveValue(id);
  await page.locator('#deleteSearchBtn').click();
  await expect(page.locator('#savedSearchSelect option')).toHaveCount(1);
});

test('invalid saved queries show errors and Escape cancels without saving', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await page.locator('#saveSearchBtn').click();
  await page.locator('#savedSearchName').fill('Invalid');
  await page.locator('#savedSearchQuery').fill('task:wrong');
  await page.locator('#confirmSaveSearchBtn').click();
  await expect(page.locator('#savedSearchFeedback')).toContainText('task:incomplete');
  await expect(page.locator('#savedSearchSelect option')).toHaveCount(1);
  await page.locator('#savedSearchQuery').press('Escape');
  await expect(page.locator('#savedSearchForm')).toBeHidden();
  await expect(page.locator('#searchModal')).toBeVisible();
});

test('an open saved search refreshes on create and save and opens from the command palette', async ({ page, createNote }) => {
  const source = await createNote('Live Work', '- [ ] Action');
  await page.keyboard.press('Control+k');
  await page.locator('#globalSearchInput').fill('task:incomplete title:Live');
  await page.locator('#saveSearchBtn').click();
  await page.locator('#savedSearchName').fill('Live tasks');
  await page.locator('#confirmSaveSearchBtn').click();
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
  await createNote('Live Second', '- [ ] Other');
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(2);
  await page.evaluate(({ path }) => window.api.saveNote(path, '- [x] Action'), source);
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill('Open Search: Live tasks');
  await page.keyboard.press('Enter');
  await expect(page.locator('#searchModal')).toBeVisible();
  await expect(page.locator('#globalSearchInput')).toHaveValue('task:incomplete title:Live');
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
});
