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

async function getScrollSyncMetrics(page, trailingText = 'Tail sentinel line.') {
  return page.evaluate((tailText) => {
    const editorHost = document.getElementById('editor');
    const preview = document.getElementById('preview');
    const editorScroller = editorHost?.querySelector('.cm-scroller');
    const tailNode = Array.from(preview?.querySelectorAll('*') || []).find((node) =>
      (node.textContent || '').includes(tailText)
    );
    const previewLastChild = preview?.lastElementChild || null;
    const previewRect = preview?.getBoundingClientRect();
    const tailRect = tailNode?.getBoundingClientRect() || null;
    const lastChildRect = previewLastChild?.getBoundingClientRect() || null;
    const previewRange = preview ? Math.max(preview.scrollHeight - preview.clientHeight, 0) : 0;
    const editorRange = editorScroller ? Math.max(editorScroller.scrollHeight - editorScroller.clientHeight, 0) : 0;
    return {
      editor: editorScroller ? {
        scrollTop: editorScroller.scrollTop,
        range: editorRange,
        clientHeight: editorScroller.clientHeight,
        scrollHeight: editorScroller.scrollHeight,
        atBottom: editorRange - editorScroller.scrollTop <= 1
      } : null,
      preview: preview ? {
        scrollTop: preview.scrollTop,
        range: previewRange,
        clientHeight: preview.clientHeight,
        scrollHeight: preview.scrollHeight,
        atBottom: previewRange - preview.scrollTop <= 1
      } : null,
      tailNodeFound: Boolean(tailNode),
      tailBottomGap: tailRect && previewRect ? previewRect.bottom - tailRect.bottom : null,
      lastChildBottomGap: lastChildRect && previewRect ? previewRect.bottom - lastChildRect.bottom : null,
      previewText: preview ? preview.textContent : ''
    };
  }, trailingText);
}

function buildScrollSyncFixture() {
  const codeLines = Array.from({ length: 120 }, (_, index) => `const line${index + 1} = ${index + 1};`).join('\n');
  return [
    '# Scroll Sync Fixture',
    '',
    '```js',
    codeLines,
    '```',
    '',
    'Tail sentinel line.'
  ].join('\n');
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

test('dirty notes surface external-change state and reject stale saves without losing editor content', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Conflict Playground', '# Conflict Playground\n\nOriginal content.\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('conflict-playground'));
  expect(openResult.success).toBe(true);

  const editResult = await page.evaluate(() =>
    window.api.uiTypeInEditor('# Conflict Playground\n\nEditor keeps this unsaved change.\n', false)
  );
  expect(editResult.success).toBe(true);

  await fs.writeFile(
    created.absolutePath,
    [
      '---',
      'title: Conflict Playground',
      `created_at: ${new Date().toISOString()}`,
      `updated_at: ${new Date().toISOString()}`,
      '---',
      '# Conflict Playground',
      '',
      'Disk version wins until the user resolves the conflict.'
    ].join('\n'),
    'utf8'
  );

  await page.locator('#saveBtn').click();

  await expect.poll(async () => {
    const state = await page.evaluate(() => window.api.uiGetState());
    return {
      hasPendingExternalChange: Boolean(state.pendingExternalChange),
      hasSaveConflict: Boolean(state.saveConflict),
      editorContent: state.editorContent
    };
  }).toEqual({
    hasPendingExternalChange: true,
    hasSaveConflict: true,
    editorContent: '# Conflict Playground\n\nEditor keeps this unsaved change.\n'
  });

  await page.getByRole('button', { name: 'Conflict Playground' }).click();

  await expect.poll(async () => {
    const state = await page.evaluate(() => window.api.uiGetState());
    return {
      hasSaveConflict: Boolean(state.saveConflict),
      editorContent: state.editorContent
    };
  }).toEqual({
    hasSaveConflict: true,
    editorContent: '# Conflict Playground\n\nEditor keeps this unsaved change.\n'
  });

  const saved = await readCollectionNote(created.path);
  expect(saved).toContain('Disk version wins until the user resolves the conflict.');
  expect(saved).not.toContain('Editor keeps this unsaved change.');
});

test('typing again while a successful save result is still in flight does not self-conflict on the next autosave', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Autosave Race', '# Autosave Race\n\nOriginal content.\n');

  await page.evaluate(() => {
    if (window.__saveDelayInstalled) return;
    const originalSaveNote = window.api.saveNote;
    window.api.saveNote = (...args) =>
      new Promise((resolve, reject) => {
        originalSaveNote(...args).then(
          (result) => setTimeout(() => resolve(result), 1200),
          reject
        );
      });
    window.__saveDelayInstalled = true;
  });

  const openResult = await page.evaluate(() => window.api.uiOpenNote('autosave-race'));
  expect(openResult.success).toBe(true);

  const firstEdit = await page.evaluate(() =>
    window.api.uiTypeInEditor('# Autosave Race\n\nFirst autosave payload.\n', false)
  );
  expect(firstEdit.success).toBe(true);

  await page.waitForTimeout(1700);

  const secondEdit = await page.evaluate(() =>
    window.api.uiTypeInEditor('\nSecond wave of typing.\n', true)
  );
  expect(secondEdit.success).toBe(true);

  await expect.poll(async () => {
    const state = await page.evaluate(() => window.api.uiGetState());
    return {
      hasSaveConflict: Boolean(state.saveConflict),
      editorContent: state.editorContent,
      autosaveStatus: state.autosaveStatus
    };
  }, { timeout: 8000 }).toEqual({
    hasSaveConflict: false,
    editorContent: '# Autosave Race\n\nFirst autosave payload.\n\nSecond wave of typing.\n',
    autosaveStatus: 'Saved'
  });

  const saved = await readCollectionNote(created.path);
  expect(saved).toContain('First autosave payload.');
  expect(saved).toContain('Second wave of typing.');
});

test('note history modal lists revisions and restores a selected revision', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('History Recovery', '# History Recovery\n\nVersion one.\n');

  const firstSave = await page.evaluate(({ relPath, body }) => window.api.saveNote(relPath, body), {
    relPath: created.path,
    body: '# History Recovery\n\nVersion two.\n'
  });
  expect(firstSave.ok).toBe(true);

  const secondSave = await page.evaluate(({ relPath, body }) => window.api.saveNote(relPath, body), {
    relPath: created.path,
    body: '# History Recovery\n\nVersion three.\n'
  });
  expect(secondSave.ok).toBe(true);

  const historyBefore = await page.evaluate(async (relPath) => {
    const response = await window.api.listNoteHistory(relPath);
    return response.revisions || response;
  }, created.path);
  expect(historyBefore).toHaveLength(2);

  const openResult = await page.evaluate(() => window.api.uiOpenNote('history-recovery'));
  expect(openResult.success).toBe(true);

  await page.locator('#historyBtn').click();
  await expect(page.locator('#historyModal')).toBeVisible();
  await expect(page.locator('#historyList .history-entry')).toHaveCount(2);

  const historyEntries = page.locator('#historyList .history-entry');
  await historyEntries.last().click();
  await expect(page.locator('#historyPreviewContent')).toContainText('Version one.');

  await page.locator('#historyRestoreBtn').click();
  await expect(page.locator('#historyModal')).toBeHidden();

  await expect.poll(async () => {
    const state = await page.evaluate(() => window.api.uiGetState());
    return {
      autosaveStatus: state.autosaveStatus,
      hasVersionOne: state.editorContent.includes('Version one.'),
      hasVersionThree: state.editorContent.includes('Version three.')
    };
  }).toEqual({
    autosaveStatus: 'Restored revision',
    hasVersionOne: true,
    hasVersionThree: false
  });

  const saved = await readCollectionNote(created.path);
  expect(saved).toContain('Version one.');
  expect(saved).not.toContain('Version three.');

  const historyAfter = await page.evaluate(async (relPath) => {
    const response = await window.api.listNoteHistory(relPath);
    return response.revisions || response;
  }, created.path);
  expect(historyAfter).toHaveLength(3);
  expect(historyAfter[0].reason).toBe('restore-backup');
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

test('ctrl+end keeps the preview pinned to the real bottom of the rendered document', async ({ page, createNote }, testInfo) => {
  await createNote('Scroll Sync Ctrl End', buildScrollSyncFixture());

  const openResult = await page.evaluate(() => window.api.uiOpenNote('scroll-sync-ctrl-end'));
  expect(openResult.success).toBe(true);

  const editor = page.locator('#editor');
  await editor.click();

  await page.keyboard.press('PageDown');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('PageDown');

  await expect.poll(async () => {
    const metrics = await getScrollSyncMetrics(page);
    return metrics.preview?.atBottom;
  }).toBe(true);

  await page.keyboard.press('Control+Home');
  await expect.poll(async () => {
    const metrics = await getScrollSyncMetrics(page);
    return metrics.editor?.scrollTop || 0;
  }).toBeLessThanOrEqual(5);

  await page.keyboard.press('Control+End');
  await page.waitForTimeout(400);

  let ctrlEndMetrics = null;
  try {
    ctrlEndMetrics = await getScrollSyncMetrics(page);
    expect((ctrlEndMetrics.editor?.range ?? 0) - (ctrlEndMetrics.editor?.scrollTop ?? 0)).toBeLessThanOrEqual(8);
    expect(ctrlEndMetrics.preview?.atBottom).toBe(true);
    expect(ctrlEndMetrics.tailNodeFound).toBe(true);
    expect(ctrlEndMetrics.tailBottomGap).toBeGreaterThanOrEqual(0);
  } catch (error) {
    const attachmentPath = testInfo.outputPath('ctrl-end-scroll-metrics.json');
    await fs.writeFile(attachmentPath, JSON.stringify(ctrlEndMetrics, null, 2), 'utf8');
    await testInfo.attach('ctrl-end-scroll-metrics.json', {
      path: attachmentPath,
      contentType: 'application/json'
    });
    await attachRendererDebugContext(page, testInfo, 'ctrl-end-renderer-debug');
    throw error;
  }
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


