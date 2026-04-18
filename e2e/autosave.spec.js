const fs = require('fs').promises;
const path = require('path');
const { test, expect } = require('./fixtures');

async function attachRendererDebugContext(page, testInfo, label = 'renderer-debug') {
  const [debugLogs, uiState] = await Promise.all([
    page.evaluate(() => window.api.uiGetDebugLogs(120)),
    page.evaluate(() => window.api.uiGetState())
  ]);

  const body = JSON.stringify({
    debugLogs,
    uiState
  }, null, 2);

  const attachmentPath = testInfo.outputPath(`${label}.json`);
  await fs.writeFile(attachmentPath, body, 'utf8');
  await testInfo.attach(`${label}.json`, {
    path: attachmentPath,
    contentType: 'application/json'
  });
}

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  await attachRendererDebugContext(page, testInfo, 'renderer-debug-on-failure');
});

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

test('rename-note updates the file path and note metadata', async ({ page, appContext, createNote }) => {
  const created = await createNote('Deploy Scratchpad', '# Deploy Scratchpad\n\nOriginal content.\n');
  const originalAbsolutePath = created.absolutePath;

  const renameResult = await page.evaluate(({ relPath, title }) => {
    return window.api.renameNote(relPath, title);
  }, {
    relPath: created.path,
    title: 'Deployment Runbook'
  });

  expect(renameResult.error).toBeUndefined();
  expect(renameResult.newPath).toMatch(/^data\/notes\/deployment-runbook(?:-\d+)?\.md$/);

  await expect.poll(async () => {
    try {
      await fs.access(originalAbsolutePath);
      return 'present';
    } catch {
      return 'missing';
    }
  }).toBe('missing');

  const renamedAbsolutePath = path.join(appContext.collectionRoot, renameResult.newPath.replace(/\//g, path.sep));
  const renamedContent = await fs.readFile(renamedAbsolutePath, 'utf8');
  expect(renamedContent).toContain('title: Deployment Runbook');
  expect(renamedContent).toContain('Original content.');

  const readResult = await page.evaluate((relPath) => window.api.readNote(relPath), renameResult.newPath);
  expect(readResult.metadata.title).toBe('Deployment Runbook');

  const listResult = await page.evaluate(() => window.api.listNotes());
  const slugs = (listResult.notes || []).map((note) => note.slug);
  expect(slugs).toContain('deployment-runbook');
  expect(slugs).not.toContain('deploy-scratchpad');
});

test('ui autosave updates the note and index in a fresh test collection', async ({ page, createNote, readCollectionNote }, testInfo) => {
  const created = await createNote('Cluster Checklist', '# Cluster Checklist\n\n- [ ] Verify ingress\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('cluster-checklist'));
  expect(openResult.success).toBe(true);

  const editResult = await page.evaluate(() =>
    window.api.uiTypeInEditor('# Cluster Checklist\n\n- [ ] Verify ingress\n- [ ] Review kubectl context\n', false)
  );
  expect(editResult.success).toBe(true);

  const autosaveResult = await page.evaluate(() => window.api.uiWaitForAutosave(8000));
  expect(autosaveResult.success).toBe(true);
  expect(autosaveResult.finalStatus).toBe('Saved');

  const uiState = await page.evaluate(() => window.api.uiGetState());
  try {
    expect(uiState.currentPath).toBe(created.path);
  } catch (error) {
    await attachRendererDebugContext(page, testInfo, 'ui-autosave-current-path-failure');
    throw error;
  }
  expect(uiState.editorContent).toContain('Review kubectl context');

  const saved = await readCollectionNote(created.path);
  expect(saved).toContain('Review kubectl context');

  const searchResult = await page.evaluate(() => window.api.search('kubectl context'));
  expect(searchResult.results.some((result) => result.path === created.path)).toBe(true);
});

test('switching notes persists pending edits before the autosave timer fires', async ({ page, createNote, readCollectionNote }) => {
  const first = await createNote('Draft One', '# Draft One\n\nOriginal text.\n');
  const second = await createNote('Draft Two', '# Draft Two\n\nSecond note.\n');

  const openFirst = await page.evaluate(() => window.api.uiOpenNote('draft-one'));
  expect(openFirst.success).toBe(true);

  const editResult = await page.evaluate(() => window.api.uiTypeInEditor('\nPending switch save.\n', true));
  expect(editResult.success).toBe(true);

  const openSecond = await page.evaluate(() => window.api.uiOpenNote('draft-two'));
  expect(openSecond.success).toBe(true);

  await expect(page.locator('#noteTitle')).toHaveText('Draft Two');

  const savedFirst = await readCollectionNote(first.path);
  expect(savedFirst).toContain('Pending switch save.');

  const rereadFirst = await page.evaluate((relPath) => window.api.readNote(relPath), first.path);
  expect(rereadFirst.content).toContain('Pending switch save.');
  expect(rereadFirst.content).not.toContain(second.path);
});

test('toggle-task updates the backing note through the virtual incomplete tasks view', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Daily Ops', '# Daily Ops\n\n- [ ] Rotate credentials\n');

  const openVirtualResult = await page.evaluate(() => window.api.uiOpenNote('__incomplete-tasks__'));
  expect(openVirtualResult.success).toBe(true);

  const taskCheckbox = page.locator('#preview input[type="checkbox"]').first();
  await expect(taskCheckbox).toBeVisible();
  await taskCheckbox.check();

  await expect.poll(async () => {
    const content = await readCollectionNote(created.path);
    return content.includes('- [x] Rotate credentials');
  }).toBe(true);

  const virtualState = await page.evaluate(() => window.api.uiGetState());
  expect(virtualState.currentSlug).toBe('incomplete-tasks');
});

test('global search can open a matching note from the modal', async ({ page, createNote }) => {
  const created = await createNote('Kubernetes Networking', '# Kubernetes Networking\n\nCNI debugging and pod routing.\n');

  await page.getByRole('button', { name: 'Search Notes... Ctrl+K' }).click();
  await page.locator('#globalSearchInput').fill('pod routing');
  const resultButton = page.locator('.search-result-item').first();
  await expect(resultButton).toBeVisible();
  await resultButton.click();

  await expect(page.locator('#noteTitle')).toHaveText('Kubernetes Networking');

  const uiState = await page.evaluate(() => window.api.uiGetState());
  expect(uiState.currentPath).toBe(created.path);
  expect(uiState.editorContent).toContain('pod routing');
});

test('deleting the open note selects home and keeps real keyboard focus in the editor', async ({ page, createNote }) => {
  const created = await createNote('Delete Me', '# Delete Me\n\nTemporary content.\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('delete-me'));
  expect(openResult.success).toBe(true);

  await expect(page.locator('#noteTitle')).toHaveText('Delete Me');
  await expect.poll(async () => (await page.evaluate(() => window.api.uiGetState())).editorDisabled).toBe(false);

  await page.locator('#deleteBtn').click();
  await page.locator('#deleteConfirmBtn').click();

  await expect(page.locator('#noteTitle')).toHaveText(/home/i);
  await expect.poll(async () => (await page.evaluate(() => window.api.uiGetState())).editorDisabled).toBe(false);
  await expect.poll(async () => page.evaluate(() => !!document.activeElement?.closest('#editor'))).toBe(true);

  const uiState = await page.evaluate(() => window.api.uiGetState());
  expect(uiState.currentPath).toMatch(/^data\/notes\/home(?:-\d+)?\.md$/);
  expect(uiState.currentPath).not.toBe(created.path);
  expect(uiState.editorDisabled).toBe(false);

  const appendResult = await page.evaluate(() => window.api.uiTypeInEditor('\nTyping still works.', true));
  expect(appendResult.success).toBe(true);

  await expect.poll(async () => (await page.evaluate(() => window.api.uiGetState())).editorContent).toMatch(/Typing still works\./);
});

test('global search renders note-type badges for results', async ({ page, createNote }) => {
  await createNote('SQL Scratchpad', '```sql\nselect id, name from accounts;\n```');

  await page.getByRole('button', { name: 'Search Notes... Ctrl+K' }).click();
  await page.locator('#globalSearchInput').fill('accounts');

  const resultButton = page.locator('.search-result-item').first();
  await expect(resultButton).toBeVisible();
  await expect(resultButton.locator('.search-result-badge.note-type')).toHaveText('code');
});

test('global search highlights matched terms in the title and snippet', async ({ page, createNote }) => {
  await createNote('Kubernetes Routing Guide', '# Kubernetes Routing Guide\n\nTroubleshoot pod routing across clusters.\n');

  await page.getByRole('button', { name: 'Search Notes... Ctrl+K' }).click();
  await page.locator('#globalSearchInput').fill('routing');

  const resultButton = page.locator('.search-result-item').first();
  await expect(resultButton).toBeVisible();
  await expect(resultButton.locator('.search-result-title .search-result-highlight')).toHaveText('Routing');
  await expect(resultButton.locator('.search-result-snippet .search-result-highlight').first()).toHaveText(/routing/i);
});

test('ctrl+n selects the new note and places it at the top of the unpinned sidebar notes', async ({ page, createNote }, testInfo) => {
  await createNote('Older Working Note', '# Older Working Note\n\nExisting content.\n');

  await page.keyboard.press('Control+N');
  await expect(page.locator('#newNoteModal')).toBeVisible();
  await page.locator('#newNoteInput').fill('Newest Note');
  await page.locator('#newNoteConfirmBtn').click();

  try {
    await expect(page.locator('#noteTitle')).toHaveText('Newest Note');
  } catch (error) {
    await attachRendererDebugContext(page, testInfo, 'ctrl-n-note-selection-failure');
    throw error;
  }
  await expect.poll(async () => {
    return page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('#noteList .note-open-btn'));
      const unpinnedButtons = buttons.filter((button) => !button.classList.contains('pinned'));
      return {
        selectedText: buttons.find((button) => button.classList.contains('selected'))?.textContent?.trim() || '',
        firstUnpinnedText: unpinnedButtons[0]?.textContent?.trim() || ''
      };
    });
  }).toEqual({
    selectedText: 'Newest Note',
    firstUnpinnedText: 'Newest Note'
  });
});
test('clicking a missing preview link materializes only one note', async ({ page, createNote }) => {
  await createNote('Link Source', '# Link Source\n\nCreate this: [[new-note]]\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('link-source'));
  expect(openResult.success).toBe(true);

  const missingLink = page.locator('#preview a.missing-link', { hasText: 'new-note' }).first();
  await expect(missingLink).toBeVisible();
  await missingLink.click();

  await expect(page.locator('#noteTitle')).toHaveText('new-note');
  await expect.poll(async () => {
    const result = await page.evaluate(() => window.api.listNotes());
    return (result.notes || []).filter((note) => /^new-note(?:-\d+)?$/.test(note.slug)).map((note) => note.slug);
  }).toEqual(['new-note']);

  const reopenSource = await page.evaluate(() => window.api.uiOpenNote('link-source'));
  expect(reopenSource.success).toBe(true);

  await expect(page.locator('#preview a.missing-link', { hasText: 'new-note' })).toHaveCount(0);
  const resolvedLink = page.locator('#preview a', { hasText: 'new-note' }).first();
  await expect(resolvedLink).toBeVisible();
  await resolvedLink.click();
  await expect(page.locator('#noteTitle')).toHaveText('new-note');

  await expect.poll(async () => {
    const result = await page.evaluate(() => window.api.listNotes());
    return (result.notes || []).filter((note) => /^new-note(?:-\d+)?$/.test(note.slug)).map((note) => note.slug);
  }).toEqual(['new-note']);
});
test('each test run starts from a clean collection', async ({ page }) => {
  const response = await page.evaluate(() => window.api.listNotes());
  const notes = response.notes || [];
  const slugs = notes.map((note) => note.slug);

  expect(notes).toHaveLength(3);
  expect(slugs).toContain('__incomplete-tasks__');
  expect(slugs.some((slug) => slug.startsWith('home'))).toBe(true);
  expect(slugs).toContain('wsl2-and-kubernetes-script');
  expect(slugs).not.toContain('cluster-checklist');
  expect(slugs).not.toContain('deployment-runbook');
  expect(slugs).not.toContain('daily-ops');
  expect(slugs).not.toContain('kubernetes-networking');
});


