const fs = require('fs').promises;
const { test, expect } = require('./fixtures');

test('save-note persists changes to the isolated test collection', async ({ page, appContext, createNote, readCollectionNote }) => {
  const collectionInfo = await page.evaluate(() => window.api.getCurrentCollection());
  expect(collectionInfo.path).toBe(appContext.collectionRoot);

  const created = await createNote('WSL2 and Kubernetes Script', 'Initial content.');
  expect(created.path).toMatch(/^data\/notes\/wsl2-and-kubernetes-script(?:-\d+)?\.md$/);

  const original = await readCollectionNote(created.path);
  const nextBody = '# WSL2 and Kubernetes Script\n\nAutosave text from Playwright.\n';

  const saveResult = await page.evaluate(({ relPath, body }) => window.api.saveNote(relPath, body), {
    relPath: created.path,
    body: nextBody
  });
  expect(saveResult.ok).toBe(true);

  const saved = await fs.readFile(created.absolutePath, 'utf8');
  expect(saved).not.toBe(original);
  expect(saved).toContain('Autosave text from Playwright.');

  const readResult = await page.evaluate((relPath) => window.api.readNote(relPath), created.path);
  expect(readResult.content).toContain('Autosave text from Playwright.');
});

test('ui autosave updates the note and index in a fresh test collection', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Cluster Checklist', '# Cluster Checklist\n\n- [ ] Verify ingress\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('cluster-checklist'));
  expect(openResult.success).toBe(true);

  const editor = page.locator('#editor');
  await expect(editor).toBeEnabled();
  await editor.fill('# Cluster Checklist\n\n- [ ] Verify ingress\n- [ ] Review kubectl context\n');

  const autosaveResult = await page.evaluate(() => window.api.uiWaitForAutosave(8000));
  expect(autosaveResult.success).toBe(true);
  expect(autosaveResult.finalStatus).toBe('Saved');

  const uiState = await page.evaluate(() => window.api.uiGetState());
  expect(uiState.currentPath).toBe(created.path);
  expect(uiState.editorContent).toContain('Review kubectl context');

  const saved = await readCollectionNote(created.path);
  expect(saved).toContain('Review kubectl context');

  const searchResult = await page.evaluate(() => window.api.search('kubectl context'));
  expect(searchResult.results.some((result) => result.path === created.path)).toBe(true);
});

test('each test run starts from a clean collection', async ({ page }) => {
  const response = await page.evaluate(() => window.api.listNotes());
  const notes = response.notes || [];
  const slugs = notes.map((note) => note.slug);

  expect(notes).toHaveLength(2);
  expect(slugs).toContain('__incomplete-tasks__');
  expect(slugs.some((slug) => slug.startsWith('home'))).toBe(true);
  expect(slugs).not.toContain('cluster-checklist');
  expect(slugs).not.toContain('wsl2-and-kubernetes-script');
});
