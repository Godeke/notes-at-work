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

test('Ctrl+S mirrors the save button and is a no-op when clean', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Keyboard Save', '# Keyboard Save\n\nOriginal content.\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('keyboard-save'));
  expect(openResult.success).toBe(true);

  const cleanStat = await fs.stat(created.absolutePath);
  await page.keyboard.press('Control+S');
  await page.waitForTimeout(250);
  expect((await fs.stat(created.absolutePath)).mtimeMs).toBe(cleanStat.mtimeMs);

  const editResult = await page.evaluate(() =>
    window.api.uiTypeInEditor('# Keyboard Save\n\nSaved with Ctrl+S.\n', false)
  );
  expect(editResult.success).toBe(true);

  await page.keyboard.press('Control+S');

  await expect.poll(
    async () => (await readCollectionNote(created.path)).includes('Saved with Ctrl+S.'),
    { timeout: 1000 }
  ).toBe(true);

  await expect.poll(
    async () => (await page.evaluate(() => window.api.uiGetState())).autosaveStatus
  ).toBe('Saved');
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

  await expect(page.locator('#conflictModal')).toBeVisible();
  await page.locator('#conflictContinueBtn').click();
  await page.keyboard.press('Control+S');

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

  await page.locator('#conflictContinueBtn').click();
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

test('external changes on dirty notes open the recovery modal and allow continuing manual review', async ({ page, createNote }) => {
  const created = await createNote('Conflict Review', '# Conflict Review\n\nOriginal content.\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('conflict-review'));
  expect(openResult.success).toBe(true);

  await page.waitForTimeout(5200);

  const editResult = await page.evaluate(() =>
    window.api.uiTypeInEditor('# Conflict Review\n\nLocal unsaved edits stay visible.\n', false)
  );
  expect(editResult.success).toBe(true);

  await fs.writeFile(
    created.absolutePath,
    [
      '---',
      'title: Conflict Review',
      `created_at: ${new Date().toISOString()}`,
      `updated_at: ${new Date().toISOString()}`,
      '---',
      '# Conflict Review',
      '',
      'Disk copy changed underneath the editor.'
    ].join('\n'),
    'utf8'
  );

  await expect.poll(async () => {
    const state = await page.evaluate(() => window.api.uiGetState());
    return {
      pendingExternalChange: Boolean(state.pendingExternalChange),
      conflictModalOpen: Boolean(state.conflictModalOpen),
      editorVisible: state.conflictEditorContent.includes('Local unsaved edits stay visible.'),
      diskVisible: state.conflictDiskContent.includes('Disk copy changed underneath the editor.'),
      baseVisible: state.conflictBaseContent.includes('Original content.')
    };
  }).toEqual({
    pendingExternalChange: true,
    conflictModalOpen: true,
    editorVisible: true,
    diskVisible: true,
    baseVisible: true
  });

  await page.locator('#conflictContinueBtn').click();

  await expect.poll(async () => {
    const state = await page.evaluate(() => window.api.uiGetState());
    return {
      conflictModalOpen: Boolean(state.conflictModalOpen),
      pendingExternalChange: Boolean(state.pendingExternalChange),
      editorContent: state.editorContent
    };
  }).toEqual({
    conflictModalOpen: false,
    pendingExternalChange: true,
    editorContent: '# Conflict Review\n\nLocal unsaved edits stay visible.\n'
  });

  await page.locator('#noteStateIndicator').click();
  await expect(page.locator('#conflictModal')).toBeVisible();
});

test('conflict recovery panels use distinct edited, modified, and captured timestamps', async ({ page, createNote }) => {
  const created = await createNote('Conflict Timing', '# Conflict Timing\n\nOriginal content.\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('conflict-timing'));
  expect(openResult.success).toBe(true);

  const editResult = await page.evaluate(() =>
    window.api.uiTypeInEditor('# Conflict Timing\n\nLocal edits should show an editor timestamp.\n', false)
  );
  expect(editResult.success).toBe(true);

  await fs.writeFile(
    created.absolutePath,
    [
      '---',
      'title: Conflict Timing',
      `created_at: ${new Date().toISOString()}`,
      `updated_at: ${new Date().toISOString()}`,
      '---',
      '# Conflict Timing',
      '',
      'Disk copy changed after the editor content.'
    ].join('\n'),
    'utf8'
  );

  await expect(page.locator('#conflictModal')).toBeVisible();
  await expect(page.locator('#conflictEditorMeta')).toContainText('Edited');
  await expect(page.locator('#conflictDiskMeta')).toContainText('Modified');
  await expect(page.locator('#conflictBaseMeta')).toContainText('Captured');
});

test('conflict recovery can reload the disk version without losing the newer file state', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Reload Conflict', '# Reload Conflict\n\nOriginal content.\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('reload-conflict'));
  expect(openResult.success).toBe(true);

  const editResult = await page.evaluate(() =>
    window.api.uiTypeInEditor('# Reload Conflict\n\nEditor copy should be discarded on reload.\n', false)
  );
  expect(editResult.success).toBe(true);

  await fs.writeFile(
    created.absolutePath,
    [
      '---',
      'title: Reload Conflict',
      `created_at: ${new Date().toISOString()}`,
      `updated_at: ${new Date().toISOString()}`,
      '---',
      '# Reload Conflict',
      '',
      'Disk copy should become the editor version.'
    ].join('\n'),
    'utf8'
  );

  await page.evaluate(() => {
    if (window.__conflictModalOpen) {
      document.getElementById('conflictContinueBtn').click();
    }
  });
  await page.keyboard.press('Control+S');
  await expect(page.locator('#conflictModal')).toBeVisible();

  await page.locator('#conflictReloadDiskBtn').click();

  await expect.poll(async () => {
    const state = await page.evaluate(() => window.api.uiGetState());
    return {
      conflictModalOpen: Boolean(state.conflictModalOpen),
      pendingExternalChange: Boolean(state.pendingExternalChange),
      hasSaveConflict: Boolean(state.saveConflict),
      autosaveStatus: state.autosaveStatus,
      editorContent: state.editorContent
    };
  }).toEqual({
    conflictModalOpen: false,
    pendingExternalChange: false,
    hasSaveConflict: false,
    autosaveStatus: 'Reloaded disk version',
    editorContent: '# Reload Conflict\n\nDisk copy should become the editor version.'
  });

  const saved = await readCollectionNote(created.path);
  expect(saved).toContain('Disk copy should become the editor version.');
  expect(saved).not.toContain('Editor copy should be discarded on reload.');
});

test('conflict recovery can keep local edits as a new note', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Recovered Conflict', '# Recovered Conflict\n\nOriginal content.\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('recovered-conflict'));
  expect(openResult.success).toBe(true);

  const editResult = await page.evaluate(() =>
    window.api.uiTypeInEditor('# Recovered Conflict\n\nLocal edits become the recovered note.\n', false)
  );
  expect(editResult.success).toBe(true);

  await fs.writeFile(
    created.absolutePath,
    [
      '---',
      'title: Recovered Conflict',
      `created_at: ${new Date().toISOString()}`,
      `updated_at: ${new Date().toISOString()}`,
      '---',
      '# Recovered Conflict',
      '',
      'Disk version remains on the original note.'
    ].join('\n'),
    'utf8'
  );

  await page.evaluate(() => {
    if (window.__conflictModalOpen) {
      document.getElementById('conflictContinueBtn').click();
    }
  });
  await page.keyboard.press('Control+S');
  await expect(page.locator('#conflictModal')).toBeVisible();

  await page.locator('#conflictKeepMineBtn').click();

  await expect.poll(async () => {
    const state = await page.evaluate(() => window.api.uiGetState());
    return {
      conflictModalOpen: Boolean(state.conflictModalOpen),
      currentSlug: state.currentSlug,
      noteTitle: state.noteTitle,
      hasRecoveredContent: state.editorContent.includes('Local edits become the recovered note.'),
      autosaveStatus: state.autosaveStatus
    };
  }).toEqual({
    conflictModalOpen: false,
    currentSlug: 'recovered-conflict-recovered',
    noteTitle: 'Recovered Conflict (Recovered)',
    hasRecoveredContent: true,
    autosaveStatus: 'Recovered to new note'
  });

  const original = await readCollectionNote(created.path);
  expect(original).toContain('Disk version remains on the original note.');
  expect(original).not.toContain('Local edits become the recovered note.');
});

test('typing again while a successful save result is still in flight does not self-conflict on the next autosave', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Autosave Race', '# Autosave Race\n\nOriginal content.\n');

  await page.evaluate(() => {
    if (window.__originalSaveNoteForTest) return;
    window.__originalSaveNoteForTest = window.api.saveNote;
    window.api.saveNote = (...args) =>
      new Promise((resolve, reject) => {
        window.__originalSaveNoteForTest(...args).then(
          (result) => setTimeout(() => resolve(result), 1200),
          reject
        );
      });
  });

  try {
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
  } finally {
    await page.evaluate(() => {
      if (window.__originalSaveNoteForTest) {
        window.api.saveNote = window.__originalSaveNoteForTest;
        delete window.__originalSaveNoteForTest;
      }
    });
  }
});

test('clicking a missing note link while autosave is already saving does not raise a self-conflict', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Link Race Source', '# Link Race Source\n\nOriginal content.\n');

  await page.evaluate(() => {
    if (window.__originalSaveNoteForMissingLinkRace) return;
    window.__originalSaveNoteForMissingLinkRace = window.api.saveNote;
    window.api.saveNote = (...args) =>
      new Promise((resolve, reject) => {
        window.__originalSaveNoteForMissingLinkRace(...args).then(
          (result) => setTimeout(() => resolve(result), 2500),
          reject
        );
      });
  });

  try {
    const openResult = await page.evaluate(() => window.api.uiOpenNote('link-race-source'));
    expect(openResult.success).toBe(true);

    const editResult = await page.evaluate(() =>
      window.api.uiTypeInEditor('\n[[linked-race-target]]\n', true)
    );
    expect(editResult.success).toBe(true);

    await page.waitForTimeout(1800);

    await page.locator('#preview a.missing-link[data-internal-slug="linked-race-target"]').click();

    await expect.poll(async () => {
      const state = await page.evaluate(() => window.api.uiGetState());
      return {
        currentSlug: state.currentSlug,
        noteTitle: state.noteTitle,
        hasSaveConflict: Boolean(state.saveConflict),
        conflictModalOpen: Boolean(state.conflictModalOpen)
      };
    }, { timeout: 10000 }).toEqual({
      currentSlug: 'linked-race-target',
      noteTitle: 'linked-race-target',
      hasSaveConflict: false,
      conflictModalOpen: false
    });

    const saved = await readCollectionNote(created.path);
    expect(saved).toContain('[[linked-race-target]]');
  } finally {
    await page.evaluate(() => {
      if (window.__originalSaveNoteForMissingLinkRace) {
        window.api.saveNote = window.__originalSaveNoteForMissingLinkRace;
        delete window.__originalSaveNoteForMissingLinkRace;
      }
    });
  }
});

test('toggling a task while an earlier save is in flight still persists the checkbox state', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Task Race Source', '# Task Race Source\n\n- [ ] Follow up\n');

  await page.evaluate(() => {
    if (window.__originalSaveNoteForTaskRace) return;
    window.__originalSaveNoteForTaskRace = window.api.saveNote;
    window.api.saveNote = (...args) =>
      new Promise((resolve, reject) => {
        window.__originalSaveNoteForTaskRace(...args).then(
          (result) => setTimeout(() => resolve(result), 2500),
          reject
        );
      });
  });

  try {
    const openResult = await page.evaluate(() => window.api.uiOpenNote('task-race-source'));
    expect(openResult.success).toBe(true);

    const editResult = await page.evaluate(() =>
      window.api.uiTypeInEditor('\nPriming save.\n', true)
    );
    expect(editResult.success).toBe(true);

    await page.waitForTimeout(1800);
    await page.locator('#preview input[type="checkbox"]').first().check();

    await expect.poll(async () => {
      const saved = await readCollectionNote(created.path);
      return {
        savedChecked: saved.includes('- [x] Follow up'),
        hasPrimingLine: saved.includes('Priming save.')
      };
    }, { timeout: 10000 }).toEqual({
      savedChecked: true,
      hasPrimingLine: true
    });

    await expect.poll(async () => {
      const state = await page.evaluate(() => window.api.uiGetState());
      return {
        hasSaveConflict: Boolean(state.saveConflict),
        conflictModalOpen: Boolean(state.conflictModalOpen)
      };
    }, { timeout: 10000 }).toEqual({
      hasSaveConflict: false,
      conflictModalOpen: false
    });
  } finally {
    await page.evaluate(() => {
      if (window.__originalSaveNoteForTaskRace) {
        window.api.saveNote = window.__originalSaveNoteForTaskRace;
        delete window.__originalSaveNoteForTaskRace;
      }
    });
  }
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

  await page.keyboard.press('Control+Shift+H');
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

test('renaming a new note keeps it selected and most recent during file notifications', async ({ page, electronApp }) => {
  await page.keyboard.press('Control+N');
  await page.locator('#newNoteInput').fill('Nightfraid');
  await page.locator('#newNoteConfirmBtn').click();
  await expect(page.locator('#noteTitle')).toHaveText('Nightfraid');

  // Deliver removal before the rename reply, as a filesystem watcher can do.
  await electronApp.evaluate(({ BrowserWindow }, servicePath) => {
    const NotesService = process.mainModule.require(servicePath);
    const originalRename = NotesService.prototype.renameNote;
    NotesService.prototype.renameNote = async function (relPath, title) {
      const result = await originalRename.call(this, relPath, title);
      BrowserWindow.getAllWindows()[0].webContents.send('notes-state-changed', {
        reason: 'note-removed', relPath
      });
      await new Promise(resolve => setTimeout(resolve, 300));
      return result;
    };
    BrowserWindow.getAllWindows()[0].webContents.send('menu-command', 'rename-note');
  }, path.join(__dirname, '..', 'src', 'notesService.js'));
  await expect(page.locator('#renameModal')).toBeVisible();
  await page.locator('#renameInput').fill('Nightfraid: Ghost Ship');
  await page.locator('#renameConfirmBtn').click();
  await expect(page.locator('#noteTitle')).toHaveText('Nightfraid: Ghost Ship');
  await expect(page.locator('#noteList .note-open-btn.selected')).toHaveText('Nightfraid: Ghost Ship');
  await expect(page.locator('#noteList .note-open-btn:not(.pinned)').first()).toHaveText('Nightfraid: Ghost Ship');
  await page.evaluate(() => window.__loadNotesForTest());
  await expect(page.locator('#noteList .note-open-btn.selected')).toHaveText('Nightfraid: Ghost Ship');
  await expect(page.locator('#noteList .note-open-btn:not(.pinned)').first()).toHaveText('Nightfraid: Ghost Ship');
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

test('editor formatting shortcuts wrap selected text and appear in the context menu', async ({ page, createNote }) => {
  await createNote('Formatting Shortcuts', '# Formatting Shortcuts\n\nbold target and italic target\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('formatting-shortcuts'));
  expect(openResult.success).toBe(true);

  await page.evaluate(() => {
    const editor = document.getElementById('editor');
    const start = editor.value.indexOf('bold target');
    editor.setSelectionRange(start, start + 'bold target'.length);
    editor.focus({ preventScroll: true });
  });
  await page.keyboard.press('Control+B');

  await page.evaluate(() => {
    const editor = document.getElementById('editor');
    const start = editor.value.indexOf('italic target');
    editor.setSelectionRange(start, start + 'italic target'.length);
    editor.focus({ preventScroll: true });
  });
  await page.keyboard.press('Control+I');

  const uiState = await page.evaluate(() => window.api.uiGetState());
  expect(uiState.editorContent).toContain('**bold target**');
  expect(uiState.editorContent).toContain('*italic target*');

  await page.evaluate(() => {
    document.getElementById('editor').dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      clientX: 100,
      clientY: 100,
      button: 2
    }));
  });

  await expect(page.locator('#editorCtxMenu')).toBeVisible();
  await expect(page.locator('#editorCtxMenu [data-action="bold"]')).toContainText('Ctrl+B');
  await expect(page.locator('#editorCtxMenu [data-action="italic"]')).toContainText('Ctrl+I');
  await expect(page.locator('#editorCtxMenu [data-action="checkbox"]')).toContainText('Ctrl+Shift+L');
});

test('editor checkbox shortcut and context menu add task prefixes to the current line', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote('Checkbox Shortcut', '# Checkbox Shortcut\n\nshortcut task\ncontext task\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('checkbox-shortcut'));
  expect(openResult.success).toBe(true);

  await page.evaluate(() => {
    const editor = document.getElementById('editor');
    const start = editor.value.indexOf('shortcut task');
    editor.setSelectionRange(start, start);
    editor.focus({ preventScroll: true });
  });
  await page.keyboard.press('Control+Shift+L');

  await page.evaluate(() => {
    const editor = document.getElementById('editor');
    const start = editor.value.indexOf('context task');
    editor.setSelectionRange(start, start);
    editor.focus({ preventScroll: true });
    editor.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      clientX: 100,
      clientY: 100,
      button: 2
    }));
  });
  await expect(page.locator('#editorCtxMenu')).toBeVisible();
  await page.locator('#editorCtxMenu [data-action="checkbox"]').click();

  const uiState = await page.evaluate(() => window.api.uiGetState());
  expect(uiState.editorContent).toContain('- [ ] shortcut task');
  expect(uiState.editorContent).toContain('- [ ] context task');

  await expect(page.locator('#preview input[type="checkbox"]')).toHaveCount(2);

  const autosaveResult = await page.evaluate(() => window.api.uiWaitForAutosave(8000));
  expect(autosaveResult.success).toBe(true);

  const saved = await readCollectionNote(created.path);
  expect(saved).toContain('- [ ] shortcut task');
  expect(saved).toContain('- [ ] context task');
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

test('undo history is cleared when opening a different note', async ({ page, createNote }) => {
  await createNote('Undo Source', '# Undo Source\n\nSource note body.\n');
  const second = await createNote('Undo Target', '# Undo Target\n\nTarget note body.\n');

  const openFirst = await page.evaluate(() => window.api.uiOpenNote('undo-source'));
  expect(openFirst.success).toBe(true);

  const editResult = await page.evaluate(() => window.api.uiTypeInEditor('\nSource note edit.\n', true));
  expect(editResult.success).toBe(true);

  const openSecond = await page.evaluate(() => window.api.uiOpenNote('undo-target'));
  expect(openSecond.success).toBe(true);
  await expect(page.locator('#noteTitle')).toHaveText('Undo Target');

  const stateBeforeUndo = await page.evaluate(() => window.api.uiGetState());

  await page.locator('#editor').click();
  await page.keyboard.press('Control+Z');

  await expect.poll(async () => {
    const state = await page.evaluate(() => window.api.uiGetState());
    return {
      currentPath: state.currentPath,
      editorContent: state.editorContent
    };
  }).toEqual({
    currentPath: second.path,
    editorContent: stateBeforeUndo.editorContent
  });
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

test('rendered loose task list checkboxes remain clickable', async ({ page, createNote, readCollectionNote }) => {
  const created = await createNote(
    'Loose Task List',
    '# Loose Task List\n\n- [ ] Follow up\n\n  Capture notes from the discussion.\n'
  );

  const openResult = await page.evaluate(() => window.api.uiOpenNote('loose-task-list'));
  expect(openResult.success).toBe(true);

  const taskCheckbox = page.locator('#preview input[type="checkbox"]').first();
  await expect(taskCheckbox).toBeVisible();
  await taskCheckbox.check();

  await expect.poll(async () => {
    const content = await readCollectionNote(created.path);
    return content.includes('- [x] Follow up');
  }).toBe(true);
});

test('global search can open a matching note from the keyboard', async ({ page, createNote }) => {
  const created = await createNote('Kubernetes Networking', '# Kubernetes Networking\n\nCNI debugging and pod routing.\n');

  await page.keyboard.press('Control+K');
  await expect(page.locator('#searchModal')).toBeVisible();
  await page.locator('#globalSearchInput').fill('pod routing');
  const resultButton = page.locator('#globalSearchResults .search-result-item').first();
  await expect(resultButton).toBeVisible();
  await page.keyboard.press('Enter');

  await expect(page.locator('#noteTitle')).toHaveText('Kubernetes Networking');

  const uiState = await page.evaluate(() => window.api.uiGetState());
  expect(uiState.currentPath).toBe(created.path);
  expect(uiState.editorContent).toContain('pod routing');
});

test('global search saves pending edits before keyboard navigation', async ({ page, createNote, readCollectionNote }) => {
  const draft = await createNote('Search Dirty Draft', '# Search Dirty Draft\n\nOriginal draft.\n');
  const target = await createNote('Search Navigation Target', '# Search Navigation Target\n\nNeedle phrase for navigation.\n');

  const openDraft = await page.evaluate(() => window.api.uiOpenNote('search-dirty-draft'));
  expect(openDraft.success).toBe(true);

  const editResult = await page.evaluate(() => window.api.uiTypeInEditor('\nUnsaved search navigation edit.\n', true));
  expect(editResult.success).toBe(true);

  await page.keyboard.press('Control+K');
  await expect(page.locator('#searchModal')).toBeVisible();
  await page.locator('#globalSearchInput').fill('Needle phrase');
  const resultButton = page.locator('#globalSearchResults .search-result-item').first();
  await expect(resultButton).toBeVisible();
  await page.keyboard.press('Enter');

  await expect(page.locator('#noteTitle')).toHaveText('Search Navigation Target');

  const uiState = await page.evaluate(() => window.api.uiGetState());
  expect(uiState.currentPath).toBe(target.path);
  expect(uiState.editorContent).toContain('Needle phrase for navigation.');

  const savedDraft = await readCollectionNote(draft.path);
  expect(savedDraft).toContain('Unsaved search navigation edit.');
});

test('command palette can run diagnostics without mouse interaction', async ({ page }) => {
  await page.keyboard.press('Control+P');
  await expect(page.locator('#commandPaletteModal')).toBeVisible();

  await page.locator('#commandPaletteInput').fill('diagnostics');

  const resultButton = page.locator('#commandPaletteResults .search-result-item').first();
  await expect(resultButton).toBeVisible();
  await expect(resultButton.locator('.search-result-badge.command-type')).toHaveText('Command');

  await page.keyboard.press('Enter');
  await expect(page.locator('#diagnosticsModal')).toBeVisible();
});

test('command palette Enter executes the current filtered command', async ({ page }) => {
  const collectionInfo = await page.evaluate(() => window.api.getCurrentCollection());
  const collectionKey = collectionInfo.path;
  const getEditorPrefs = () => page.evaluate((collectionKey) => {
    const readStore = (key) => {
      try {
        return JSON.parse(window.localStorage.getItem(key) || '{}');
      } catch {
        return {};
      }
    };
    const wrapStore = readStore('notesAtWorkEditorWrapByCollection');
    const lineNumbersStore = readStore('notesAtWorkEditorLineNumbersByCollection');
    return {
      wrapEnabled: Boolean(wrapStore[collectionKey]),
      lineNumbersEnabled: Boolean(lineNumbersStore[collectionKey])
    };
  }, collectionKey);

  await expect.poll(async () => (await page.evaluate(() => window.api.uiGetState())).editorDisabled).toBe(false);
  await page.evaluate((collectionKey) => {
    const clearPreference = (key) => {
      const store = JSON.parse(window.localStorage.getItem(key) || '{}');
      delete store[collectionKey];
      window.localStorage.setItem(key, JSON.stringify(store));
    };
    clearPreference('notesAtWorkEditorWrapByCollection');
    clearPreference('notesAtWorkEditorLineNumbersByCollection');
  }, collectionKey);

  await page.keyboard.press('Control+P');
  await expect(page.locator('#commandPaletteModal')).toBeVisible();
  await page.locator('#commandPaletteInput').fill('editor');
  await expect(page.locator('#commandPaletteResults .search-result-item')).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  await page.locator('#commandPaletteInput').fill('line numbers');
  await expect(page.locator('#commandPaletteResults .search-result-item').first()).toContainText('Show Line Numbers');
  await expect(page.locator('#commandPaletteResults .search-result-item.active')).toContainText('Show Line Numbers');
  await page.keyboard.press('Enter');
  await expect(page.locator('#commandPaletteModal')).toBeHidden();

  await expect.poll(getEditorPrefs).toEqual({
    wrapEnabled: false,
    lineNumbersEnabled: true
  });

  await page.keyboard.press('Control+P');
  await expect(page.locator('#commandPaletteModal')).toBeVisible();
  await page.locator('#commandPaletteInput').fill('word wrap');
  await expect(page.locator('#commandPaletteResults .search-result-item').first()).toContainText('Turn Word Wrap On');
  await expect(page.locator('#commandPaletteResults .search-result-item.active')).toContainText('Turn Word Wrap On');
  await page.keyboard.press('Enter');
  await expect(page.locator('#commandPaletteModal')).toBeHidden();

  await expect.poll(getEditorPrefs).toEqual({
    wrapEnabled: true,
    lineNumbersEnabled: true
  });
});

test('command palette can jump to system notes', async ({ page, createNote }) => {
  await createNote('Task Source', '# Task Source\n\n- [ ] Follow up from command palette\n');

  await page.keyboard.press('Control+P');
  await expect(page.locator('#commandPaletteModal')).toBeVisible();
  await page.locator('#commandPaletteInput').fill('incomplete tasks');
  await expect(page.locator('#commandPaletteResults .search-result-item').first()).toContainText('Open Incomplete Tasks');
  await page.keyboard.press('Enter');
  await expect(page.locator('#commandPaletteModal')).toBeHidden();
  await expect(page.locator('#noteTitle')).toHaveText('Incomplete Tasks');

  await page.keyboard.press('Control+P');
  await expect(page.locator('#commandPaletteModal')).toBeVisible();
  await page.locator('#commandPaletteInput').fill('open home');
  await expect(page.locator('#commandPaletteResults .search-result-item').first()).toContainText('Open Home');
  await page.keyboard.press('Enter');
  await expect(page.locator('#commandPaletteModal')).toBeHidden();
  await expect(page.locator('#noteTitle')).toHaveText('Home');
});

test('command palette does not surface note search results', async ({ page, createNote }) => {
  await createNote('Pod Routing Notes', '# Pod Routing Notes\n\nNetwork debugging content.\n');

  await page.keyboard.press('Control+P');
  await expect(page.locator('#commandPaletteModal')).toBeVisible();
  await page.locator('#commandPaletteInput').fill('pod routing');

  await expect(page.locator('#commandPaletteResults .search-result-item')).toHaveCount(0);
  await expect(page.locator('#commandPaletteResults .search-result-empty')).toHaveText('No commands match.');
});

test('redundant palette and native-menu chrome buttons are removed', async ({ page }) => {
  await expect(page.locator('#openSearchBtn')).toHaveCount(0);
  await expect(page.locator('#openDeletedNotesBtn')).toHaveCount(0);
  await expect(page.locator('#historyBtn')).toHaveCount(0);
  await expect(page.locator('#toggleWrapBtn')).toHaveCount(0);
  await expect(page.locator('#toggleLineNumbersBtn')).toHaveCount(0);
  await expect(page.locator('#openNewNoteBtn')).toHaveCount(0);
  await expect(page.locator('#renameBtn')).toHaveCount(0);
  await expect(page.locator('#deleteBtn')).toHaveCount(0);
  await expect(page.locator('#saveBtn')).toHaveCount(0);
  await expect(page.locator('#attachBtn')).toHaveCount(0);
  await expect(page.locator('#markdownReferenceBtn')).toHaveCount(0);
  await expect(page.locator('#collectionPath')).toHaveCount(0);
  await expect.poll(() => page.title()).toContain('notes-at-work-e2e-');
  await expect.poll(() => page.title()).not.toContain('...');
});

test('view modes hide panes and reset to dual pane on note navigation', async ({ page, createNote }) => {
  await expect(page.locator('#attachBtn')).toHaveCount(0);

  const first = await createNote('Pane Mode One', '# Pane Mode One\n\nSource body.\n');
  const second = await createNote('Pane Mode Two', '# Pane Mode Two\n\nPreview body.\n');
  const openFirst = await page.evaluate(() => window.api.uiOpenNote('pane-mode-one'));
  expect(openFirst.success).toBe(true);

  await page.evaluate(() => window.__setPaneModeForTest('source'));
  await expect.poll(async () => page.evaluate(() => window.api.uiGetState())).toMatchObject({
    paneMode: 'source',
    editorPaneVisible: true,
    previewPaneVisible: false,
    attachButtonPresent: false
  });

  await page.evaluate(() => window.__setPaneModeForTest('preview'));
  await expect.poll(async () => page.evaluate(() => window.api.uiGetState())).toMatchObject({
    paneMode: 'preview',
    editorPaneVisible: false,
    previewPaneVisible: true,
    attachButtonPresent: false
  });

  const openSecond = await page.evaluate(() => window.api.uiOpenNote('pane-mode-two'));
  expect(openSecond.success).toBe(true);
  await expect.poll(async () => page.evaluate(() => window.api.uiGetState())).toMatchObject({
    currentPath: second.path,
    paneMode: 'dual',
    editorPaneVisible: true,
    previewPaneVisible: true,
    attachButtonPresent: false
  });
  expect(first.path).not.toBe(second.path);
});

test('deleting the open note selects home and keeps real keyboard focus in the editor', async ({ page, electronApp, createNote }) => {
  const created = await createNote('Delete Me', '# Delete Me\n\nTemporary content.\n');

  const openResult = await page.evaluate(() => window.api.uiOpenNote('delete-me'));
  expect(openResult.success).toBe(true);

  await expect(page.locator('#noteTitle')).toHaveText('Delete Me');
  await expect.poll(async () => (await page.evaluate(() => window.api.uiGetState())).editorDisabled).toBe(false);

  await electronApp.evaluate(({ Menu }) => {
    Menu.getApplicationMenu().getMenuItemById('delete-note').click();
  });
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

test('deleted notes modal closes on Escape', async ({ page }) => {
  await page.keyboard.press('Control+P');
  await expect(page.locator('#commandPaletteModal')).toBeVisible();
  await page.locator('#commandPaletteInput').fill('deleted');
  await expect(page.locator('#commandPaletteResults .search-result-item').first()).toContainText('Open Deleted Notes');
  await page.keyboard.press('Enter');
  await expect(page.locator('#deletedNotesModal')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.locator('#deletedNotesModal')).toBeHidden();
});

test('global search renders note-type badges for results', async ({ page, createNote }) => {
  await createNote('SQL Scratchpad', '```sql\nselect id, name from accounts;\n```');

  await page.keyboard.press('Control+K');
  await expect(page.locator('#searchModal')).toBeVisible();
  await page.locator('#globalSearchInput').fill('accounts');

  const resultButton = page.locator('#globalSearchResults .search-result-item').first();
  await expect(resultButton).toBeVisible();
  await expect(resultButton.locator('.search-result-badge.note-type')).toHaveText('code');
});

test('global search highlights matched terms in the title and snippet', async ({ page, createNote }) => {
  await createNote('Kubernetes Routing Guide', '# Kubernetes Routing Guide\n\nTroubleshoot pod routing across clusters.\n');

  await page.keyboard.press('Control+K');
  await expect(page.locator('#searchModal')).toBeVisible();
  await page.locator('#globalSearchInput').fill('routing');

  const resultButton = page.locator('#globalSearchResults .search-result-item').first();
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

test('new note dialog buttons activate with Enter when focused', async ({ page }) => {
  await page.keyboard.press('Control+N');
  await expect(page.locator('#newNoteModal')).toBeVisible();
  await expect(page.locator('#newNoteInput')).toBeFocused();
  await page.locator('#newNoteInput').fill('Keyboard Button Note');

  await page.keyboard.press('Tab');
  await expect(page.locator('#newNoteCancelBtn')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#newNoteConfirmBtn')).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.locator('#noteTitle')).toHaveText('Keyboard Button Note');

  await page.keyboard.press('Control+N');
  await expect(page.locator('#newNoteModal')).toBeVisible();
  await expect(page.locator('#newNoteInput')).toBeFocused();
  await page.locator('#newNoteInput').fill('Cancelled Keyboard Note');
  await page.keyboard.press('Tab');
  await expect(page.locator('#newNoteCancelBtn')).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.locator('#newNoteModal')).toBeHidden();
  await expect(page.locator('#noteTitle')).toHaveText('Keyboard Button Note');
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

test('mermaid fenced blocks render as preview diagrams', async ({ page, createNote }) => {
  await createNote(
    'Mermaid Preview',
    [
      '# Mermaid Preview',
      '',
      '```mermaid',
      'flowchart TD',
      '  A[Write Markdown] --> B[Preview]',
      '  B --> C[Rendered Diagram]',
      '```'
    ].join('\n')
  );

  await expect.poll(async () => {
    const openResult = await page.evaluate(() => window.api.uiOpenNote('mermaid-preview'));
    return openResult?.success === true;
  }).toBe(true);

  const diagram = page.locator('#preview .mermaid-diagram svg').first();
  await expect(diagram).toBeVisible();
  await expect(page.locator('#preview pre code.language-mermaid')).toHaveCount(0);
  await expect(page.locator('#preview .mermaid-diagram-error')).toHaveCount(0);
});

test('rendered code block copy preserves newlines', async ({ page, electronApp, createNote }) => {
  const code = [
    'function greet(name) {',
    '  return `hello ${name}`;',
    '}'
  ].join('\n');

  await createNote(
    'Rendered Code Copy',
    [
      '# Rendered Code Copy',
      '',
      '```js',
      code,
      '```'
    ].join('\n')
  );

  await expect.poll(async () => {
    const openResult = await page.evaluate(() => window.api.uiOpenNote('rendered-code-copy'));
    return openResult?.success === true;
  }).toBe(true);

  const copyButton = page.locator('#preview pre.code-block .copy-code-btn').first();
  await expect(copyButton).toBeVisible();
  await copyButton.click();

  await expect.poll(async () => {
    return electronApp.evaluate(({ clipboard }) => clipboard.readText());
  }).toBe(code);
});

test('wiki links remain literal inside rendered code blocks', async ({ page, createNote }) => {
  await createNote(
    'Wiki Links In Code',
    [
      '# Wiki Links In Code',
      '',
      'Prose link: [[outside-code]]',
      '',
      '```js',
      'const value = "[[inside-code]]";',
      '```'
    ].join('\n')
  );

  await expect.poll(async () => {
    const openResult = await page.evaluate(() => window.api.uiOpenNote('wiki-links-in-code'));
    return openResult?.success === true;
  }).toBe(true);

  await expect(page.locator('#preview a[data-internal-slug="outside-code"]')).toHaveCount(1);
  await expect(page.locator('#preview pre code')).toContainText('[[inside-code]]');
  await expect(page.locator('#preview pre code a[data-internal-slug="inside-code"]')).toHaveCount(0);
});

test('invalid mermaid shows one contained preview error', async ({ page, createNote }) => {
  await createNote(
    'Invalid Mermaid Preview',
    [
      '# Invalid Mermaid Preview',
      '',
      '```mermaid',
      'flowchart TD',
      '  A[Valid] --> B[Preview]',
      '  C -->',
      '```'
    ].join('\n')
  );

  await expect.poll(async () => {
    const openResult = await page.evaluate(() => window.api.uiOpenNote('invalid-mermaid-preview'));
    return openResult?.success === true;
  }).toBe(true);

  await expect(page.locator('#preview .mermaid-diagram-error')).toHaveCount(1);
  await expect(page.locator('body > svg .error-text')).toHaveCount(0);
  await expect(page.locator('body > div[id^="dmermaid-diagram"]')).toHaveCount(0);
});

test('ctrl+end keeps the preview pinned to the real bottom of the rendered document', async ({ page, createNote }, testInfo) => {
  await createNote('Scroll Sync Ctrl End', buildScrollSyncFixture());

  const openResult = await page.evaluate(() => window.api.uiOpenNote('scroll-sync-ctrl-end'));
  expect(openResult.success).toBe(true);

  const editor = page.locator('#editor');
  await editor.click();

  // Page count varies with the viewport and the caret chosen by the click.
  // Establish the bottom precondition through actual keyboard navigation.
  for (let step = 0; step < 20; step++) {
    if ((await getScrollSyncMetrics(page)).editor?.atBottom) break;
    await page.keyboard.press('PageDown');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  await expect.poll(async () => (await getScrollSyncMetrics(page)).editor?.atBottom).toBe(true);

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


