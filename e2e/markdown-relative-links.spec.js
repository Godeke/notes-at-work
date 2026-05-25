const { test, expect } = require('./fixtures');

test('missing relative markdown file links do not navigate away from the app', async ({ page, createNote }) => {
  await createNote(
    'Relative Link Source',
    '# Relative Link Source\n\n| script |\n| --- |\n| [`sql/ucpmSQLsf/2026/22/010 - SfExport_Policy_Bound_PaymentDueDate.sql`](sql/ucpmSQLsf/2026/22/010%20-%20SfExport_Policy_Bound_PaymentDueDate.sql) |\n'
  );

  const openResult = await page.evaluate(() => window.api.uiOpenNote('relative-link-source'));
  expect(openResult.success).toBe(true);
  const appUrl = page.url();

  await page.locator('#preview a', { hasText: 'sql/ucpmSQLsf/2026/22/010 - SfExport_Policy_Bound_PaymentDueDate.sql' }).click();

  await expect(page.locator('#noteTitle')).toHaveText('Relative Link Source');
  await expect(page.locator('#preview')).toContainText('SfExport_Policy_Bound_PaymentDueDate.sql');
  expect(page.url()).toBe(appUrl);
});
