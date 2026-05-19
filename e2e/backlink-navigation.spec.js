const { test, expect } = require('./fixtures');

test('preview link navigation promotes the source backlink', async ({ page, createNote }) => {
  await createNote('Shared Target', '# Shared Target\n\nTarget content.\n');
  await createNote('Source A', '# Source A\n\nGo to [[shared-target]].\n');
  await createNote('Source B', '# Source B\n\nAlso go to [[shared-target]].\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('source-b'));
  expect(openResult.success).toBe(true);

  await page.locator('#preview a[data-internal-slug="shared-target"]').click();

  await expect(page.locator('#noteTitle')).toHaveText('Shared Target');
  const backlinks = page.locator('#backlinks-body a');
  await expect(backlinks).toHaveCount(2);
  await expect(backlinks.first()).toHaveText('source-b');
  await expect(backlinks.first()).toHaveClass(/preferred-backlink/);

  await expect.poll(async () => backlinks.allTextContents()).toEqual(['source-b', 'source-a']);
});

test('backlink navigation follows and truncates the active trail', async ({ page, createNote }) => {
  await createNote('Specific Issue', '# Specific Issue\n\nDetails.\n');
  await createNote('Salesforce Issues Fixed', '# Salesforce Issues Fixed\n\n[[specific-issue]]\n');
  await createNote(
    'Salesforce Migration',
    '# Salesforce Migration\n\n[[salesforce-issues-fixed]]\n\nRelated: [[specific-issue]]\n'
  );
  await createNote('Salesforce', '# Salesforce\n\n[[salesforce-migration]]\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('salesforce'));
  expect(openResult.success).toBe(true);

  await page.locator('#preview a[data-internal-slug="salesforce-migration"]').click();
  await page.locator('#preview a[data-internal-slug="salesforce-issues-fixed"]').click();
  await page.locator('#preview a[data-internal-slug="specific-issue"]').click();

  await expect(page.locator('#noteTitle')).toHaveText('Specific Issue');
  let backlinks = page.locator('#backlinks-body a');
  await expect.poll(async () => backlinks.allTextContents()).toEqual([
    'salesforce-issues-fixed',
    'salesforce-migration'
  ]);
  await expect(backlinks.first()).toHaveClass(/preferred-backlink/);

  await backlinks.first().click();
  await expect(page.locator('#noteTitle')).toHaveText('Salesforce Issues Fixed');
  backlinks = page.locator('#backlinks-body a');
  await expect(backlinks.first()).toHaveText('salesforce-migration');
  await expect(backlinks.first()).toHaveClass(/preferred-backlink/);

  await backlinks.first().click();
  await expect(page.locator('#noteTitle')).toHaveText('Salesforce Migration');
  backlinks = page.locator('#backlinks-body a');
  await expect(backlinks.first()).toHaveText('salesforce');
  await expect(backlinks.first()).toHaveClass(/preferred-backlink/);
});

test('clicking an earlier non-preferred backlink jumps back to that trail point', async ({ page, createNote }) => {
  await createNote('Specific Issue', '# Specific Issue\n\nDetails.\n');
  await createNote('Salesforce Issues Fixed', '# Salesforce Issues Fixed\n\n[[specific-issue]]\n');
  await createNote(
    'Salesforce Migration',
    '# Salesforce Migration\n\n[[salesforce-issues-fixed]]\n\nRelated: [[specific-issue]]\n'
  );
  await createNote('Salesforce', '# Salesforce\n\n[[salesforce-migration]]\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('salesforce'));
  expect(openResult.success).toBe(true);

  await page.locator('#preview a[data-internal-slug="salesforce-migration"]').click();
  await page.locator('#preview a[data-internal-slug="salesforce-issues-fixed"]').click();
  await page.locator('#preview a[data-internal-slug="specific-issue"]').click();

  const migrationBacklink = page.locator('#backlinks-body a', { hasText: 'salesforce-migration' });
  await expect(migrationBacklink).not.toHaveClass(/preferred-backlink/);
  await migrationBacklink.click();

  await expect(page.locator('#noteTitle')).toHaveText('Salesforce Migration');
  const backlinks = page.locator('#backlinks-body a');
  await expect(backlinks.first()).toHaveText('salesforce');
  await expect(backlinks.first()).toHaveClass(/preferred-backlink/);
});
