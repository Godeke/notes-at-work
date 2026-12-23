const { test, expect } = require('./fixtures');

async function mockAi(electronApp) {
  await electronApp.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('openai-status');
    ipcMain.handle('openai-status', () => ({ configured: true }));
    ipcMain.removeHandler('openai-generate');
    ipcMain.handle('openai-generate', (_, payload) => ({ text: `Response to: ${payload.text}` }));
  });
}

test('selection preview, optional insertion, autosave and undo', async ({ page, electronApp, createNote, readCollectionNote }) => {
  await mockAi(electronApp);
  const note = await createNote('AI Selection', 'Alpha Beta Gamma');
  await page.evaluate(async () => {
    await window.api.uiOpenNote('ai-selection');
    const editor = document.getElementById('editor');
    const start = editor.value.indexOf('Beta');
    editor.setSelectionRange(start, start + 'Beta'.length);
  });
  await page.locator('#askOpenAiBtn').click();
  await expect(page.locator('#aiSource')).toHaveValue('Beta');
  await page.locator('#aiModel').fill('test-model');
  await page.locator('#aiPrompt').fill('Summarize');
  await page.locator('#aiSend').click();
  await expect(page.locator('#aiResponse')).toHaveValue('Response to: Beta');
  expect(await page.evaluate(() => document.getElementById('editor').value)).toBe('\nAlpha Beta Gamma');
  await page.locator('#aiInsert').click();
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').value)).toBe('\nAlpha Beta\n\nResponse to: Beta\n\n Gamma');
  await expect.poll(() => readCollectionNote(note.path)).toContain('Response to: Beta');
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => document.getElementById('editor').value)).toBe('\nAlpha Beta Gamma');
});

test('whole note, discard, and changed-note protection', async ({ page, electronApp, createNote }) => {
  await mockAi(electronApp);
  await createNote('AI Whole', 'Whole note text');
  await page.evaluate(() => window.api.uiOpenNote('ai-whole'));
  await page.locator('#askOpenAiBtn').click();
  await expect(page.locator('#aiScope')).toHaveValue('note');
  await expect(page.locator('#aiSource')).toHaveValue('\nWhole note text');
  await page.locator('#aiModel').fill('test-model');
  await page.locator('#aiPrompt').fill('Summarize');
  await page.locator('#aiSend').click();
  await expect(page.locator('#aiInsert')).toBeEnabled();
  await page.evaluate(() => window.api.uiTypeInEditor('Changed text', false));
  await page.locator('#aiInsert').click();
  await expect(page.locator('#aiStatus')).toContainText('note has changed');
  await page.locator('#aiClose').click();
  expect(await page.evaluate(() => document.getElementById('editor').value)).toBe('Changed text');
});
