const { test, expect, appArgs } = require('./fixtures');
const path = require('path');
const { _electron: electron } = require('playwright');
const fs = require('fs').promises;

test('note positions survive switching and the last note reopens after reload', async ({ page, createNote }) => {
  const body = Array.from({ length: 150 }, (_, index) => `Line ${index}: workspace text`).join('\n');
  await createNote('Workspace First', body);
  await createNote('Workspace Second', 'Second note');
  await page.evaluate(() => window.api.uiOpenNote('workspace-first'));
  await expect(page.locator('#noteTitle')).toHaveText('Workspace First');
  await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const editor = document.getElementById('editor');
    editor.setSelectionRange(320, 325, { scrollIntoView: false });
    editor.scrollTop = 600;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const position = await page.evaluate(() => ({ start: document.getElementById('editor').selectionStart, top: document.getElementById('editor').scrollTop }));
  expect(position.top).toBeGreaterThan(0);
  await page.evaluate(() => window.api.uiOpenNote('workspace-second'));
  await expect(page.locator('#noteTitle')).toHaveText('Workspace Second');
  await page.evaluate(() => window.api.uiOpenNote('workspace-first'));
  await expect(page.locator('#noteTitle')).toHaveText('Workspace First');
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').selectionStart)).toBe(320);
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').scrollTop)).toBe(position.top);
  await page.reload();
  await expect(page.locator('#noteTitle')).toHaveText('Workspace First');
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').selectionStart)).toBe(320);
});

test('secondary save conflicts retain edits and preserve the external file', async ({ page, electronApp, createNote, readCollectionNote }) => {
  const note = await createNote('Secondary Conflict', 'Original');
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill('Open Second Note');
  await page.keyboard.press('Enter');
  await page.locator('#secondaryNote').selectOption(note.path);
  await expect(page.locator('#secondaryEditor .cm-content')).toContainText('Original');
  await page.locator('#secondaryEditor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Unsaved secondary edit');
  await fs.appendFile(note.absolutePath, '\nExternal winner', 'utf8');
  await page.locator('#secondarySave').click();
  await expect(page.locator('#secondaryStatus')).toContainText('Save conflict');
  await expect(page.locator('#secondaryEditor .cm-content')).toContainText('Unsaved secondary edit');
  expect(await readCollectionNote(note.path)).toContain('External winner');
  expect(await readCollectionNote(note.path)).not.toContain('Unsaved secondary edit');
  await page.locator('#secondaryClose').click();
  await expect(page.locator('#secondaryPane')).toBeVisible();
  expect(await electronApp.evaluate(({ BrowserWindow }) => new Promise(resolve => {
    const window = BrowserWindow.getAllWindows()[0];
    window.once('close', () => setTimeout(() => resolve(!window.isDestroyed()), 200));
    window.close();
  }))).toBe(true);
  await expect(page.locator('#secondaryEditor .cm-content')).toContainText('Unsaved secondary edit');
  await page.locator('#secondaryReload').click();
  await expect(page.locator('#secondaryEditor .cm-content')).toContainText('External winner');
  await expect(page.locator('#secondaryEditor .cm-content')).not.toContainText('Unsaved secondary edit');
});

test('second note edits save independently and survive workspace reload', async ({ page, createNote, readCollectionNote }) => {
  const note = await createNote('Second Workspace Note', 'Secondary original');
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill('Open Second Note');
  await page.keyboard.press('Enter');
  await expect(page.locator('#secondaryPane')).toBeVisible();
  await page.locator('#secondaryNote').selectOption(note.path);
  await expect(page.locator('#secondaryEditor .cm-content')).toContainText('Secondary original');
  await page.locator('#secondaryEditor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Appended in second pane');
  await page.locator('#secondarySave').click();
  await expect(page.locator('#secondaryStatus')).toHaveText('Saved');
  expect(await readCollectionNote(note.path)).toContain('Appended in second pane');
  const primaryTitle = await page.locator('#noteTitle').textContent();
  await page.reload();
  await expect(page.locator('#noteTitle')).toHaveText(primaryTitle);
  await expect(page.locator('#secondaryPane')).toBeVisible();
  await expect(page.locator('#secondaryNote')).toHaveValue(note.path);
  await expect(page.locator('#secondaryEditor .cm-content')).toContainText('Appended in second pane');
  await page.locator('#secondaryClose').click();
  await expect(page.locator('#secondaryPane')).toBeHidden();
});

test('last note and selection survive a complete process restart', async ({ appContext }) => {
  test.setTimeout(45000);
  const launch = () => electron.launch({
    ...(process.env.NOTES_AT_WORK_TEST_EXECUTABLE ? { executablePath: process.env.NOTES_AT_WORK_TEST_EXECUTABLE } : {}),
    args: appArgs(appContext),
    env: { ...process.env, APPDATA: appContext.appDataRoot, LOCALAPPDATA: appContext.appDataRoot, NOTES_AT_WORK_CONFIG_PATH: appContext.configPath,
      NOTES_AT_WORK_CAPTURE_SHORTCUT: 'Control+Alt+Shift+F12' }
  });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    await page.waitForFunction(() => Boolean(window.api) && Boolean(window.slugToPath?.['wsl2-and-kubernetes-script']));
    await expect(page.locator('#noteTitle')).toHaveText('Home');
    await page.evaluate(() => window.api.uiOpenNote('wsl2-and-kubernetes-script'));
    await expect(page.locator('#noteTitle')).toHaveText('WSL2 and Kubernetes Script');
    await page.evaluate(() => document.getElementById('editor').setSelectionRange(10, 15, { scrollIntoView: false }));
    const secondary = await page.evaluate(() => window.api.createNote('Restart Secondary', Array.from({ length: 150 }, (_, index) => `Secondary line ${index}`).join('\n')));
    await page.keyboard.press('Control+p');
    await page.locator('#commandPaletteInput').fill('Open Second Note');
    await page.keyboard.press('Enter');
    await page.locator('#secondaryNote').selectOption(secondary.path);
    await expect(page.locator('#secondaryEditor .cm-content')).toContainText('Secondary line 0');
    const secondaryPosition = await page.evaluate(async () => {
      const { EditorView } = await import('../node_modules/@codemirror/view/dist/index.js');
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const view = EditorView.findFromDOM(document.querySelector('#secondaryEditor .cm-editor'));
      view.dispatch({ selection: { anchor: 100, head: 110 } });
      view.scrollDOM.scrollTop = 500;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const active = EditorView.findFromDOM(document.querySelector('#secondaryEditor .cm-editor'));
      return { start: active.state.selection.main.from, top: active.scrollDOM.scrollTop };
    });
    expect(secondaryPosition.start).toBe(100);
    const closed = app.waitForEvent('close');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await closed;
    app = await launch();
    page = await app.firstWindow();
    await expect(page.locator('#noteTitle')).toHaveText('WSL2 and Kubernetes Script');
    await expect.poll(() => page.evaluate(() => document.getElementById('editor').selectionStart)).toBe(10);
    await expect.poll(() => page.evaluate(() => document.getElementById('editor').selectionEnd)).toBe(15);
    await expect(page.locator('#secondaryPane')).toBeVisible();
    await expect(page.locator('#secondaryNote')).toHaveValue(secondary.path);
    await expect.poll(() => page.evaluate(async () => {
      const { EditorView } = await import('../node_modules/@codemirror/view/dist/index.js');
      return EditorView.findFromDOM(document.querySelector('#secondaryEditor .cm-editor')).state.selection.main.from;
    })).toBe(secondaryPosition.start);
    await expect.poll(() => page.locator('#secondaryEditor .cm-scroller').evaluate(element => element.scrollTop)).toBe(secondaryPosition.top);
  } finally { await app.close(); }
});

test('switching collections flushes both notes and restores the original workspace', async ({ page, createNote, appContext, readCollectionNote }) => {
  const primary = await createNote('Collection Primary', 'Primary');
  const secondary = await createNote('Collection Secondary', 'Secondary');
  await page.evaluate(() => window.api.uiOpenNote('collection-primary'));
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill('Open Second Note');
  await page.keyboard.press('Enter');
  await page.locator('#secondaryNote').selectOption(secondary.path);
  await expect(page.locator('#secondaryEditor .cm-content')).toContainText('Secondary');
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' primary pending');
  await page.locator('#secondaryEditor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' secondary pending');
  const other = path.join(appContext.root, 'other-workspace');
  await fs.mkdir(path.join(other, 'data', 'notes'), { recursive: true });
  await fs.writeFile(path.join(other, 'data', 'notes', 'home.md'), '---\ntitle: Other Home\n---\nOther collection', 'utf8');
  await page.evaluate(collection => window.api.openCollection(collection), other);
  await expect(page.locator('#noteTitle')).toHaveText('Other Home');
  await expect(page.locator('#secondaryPane')).toBeHidden();
  expect(await readCollectionNote(primary.path)).toContain('primary pending');
  expect(await readCollectionNote(secondary.path)).toContain('secondary pending');
  await page.evaluate(collection => window.api.openCollection(collection), appContext.collectionRoot);
  await expect(page.locator('#noteTitle')).toHaveText('Collection Primary');
  await expect(page.locator('#secondaryPane')).toBeVisible();
  await expect(page.locator('#secondaryNote')).toHaveValue(secondary.path);
  await expect(page.locator('#secondaryEditor .cm-content')).toContainText('secondary pending');
});
