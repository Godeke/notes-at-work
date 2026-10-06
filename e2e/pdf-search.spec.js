const { test, expect } = require('./fixtures');
const { pdfFixture } = require('../tests/helpers/pdfFixture');
const fs = require('fs').promises;
const path = require('path');
const { _electron: electron } = require('playwright');
const { createCanvas } = require('@napi-rs/canvas');
const { scannedPdfFixture } = require('../tests/helpers/scannedPdfFixture');

test('image attachment OCR is searchable, opens the image, and removes deleted matches', async ({ page, electronApp, appContext, createNote }) => {
  const note = await createNote('Image Reference', 'Owner');
  const canvas = createCanvas(1200, 220);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 1200, 220);
  context.fillStyle = 'black';
  context.font = '48px Arial';
  context.fillText('Image workflow evidence', 40, 110);
  const attached = await page.evaluate(({ notePath, data }) => window.api.attachFile(notePath, 'evidence.png', data), { notePath: note.path, data: canvas.toBuffer('image/png').toString('base64') });
  await expect.poll(async () => (await page.evaluate(() => window.api.search('Image workflow evidence'))).attachmentMatches?.length || 0, { timeout: 20000 }).toBe(1);
  const result = (await page.evaluate(() => window.api.search('Image workflow evidence'))).attachmentMatches[0];
  expect(result.attachment).toMatchObject({ source: 'ocr', kind: 'image' });
  await page.keyboard.press('Control+k');
  await page.locator('#globalSearchInput').fill('Image workflow evidence');
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect.poll(() => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some(window => window.webContents.getURL().endsWith('evidence.png')))).toBe(true);
  await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('evidence.png')).destroy());
  await fs.unlink(path.join(appContext.collectionRoot, attached.path));
  await expect.poll(async () => (await page.evaluate(() => window.api.search('Image workflow evidence'))).attachmentMatches?.length || 0).toBe(0);
});

test('scanned PDF OCR becomes a page-specific global search result through status controls', async ({ page, createNote }) => {
  const note = await createNote('Scanned Reference', 'Owner without image words');
  const canvas = createCanvas(1200, 220);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 1200, 220);
  context.fillStyle = 'black';
  context.font = '48px Arial';
  context.fillText('Scanned workflow evidence', 40, 110);
  const bytes = scannedPdfFixture(canvas.toBuffer('image/jpeg'), 1200, 220);
  await page.evaluate(({ notePath, data }) => window.api.attachFile(notePath, 'scan.pdf', data), { notePath: note.path, data: bytes.toString('base64') });
  await expect.poll(async () => (await page.evaluate(() => window.api.getPdfIndexStatus()))[0]?.status).toBe('needs-ocr');
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill('Attachment Indexing Status');
  await page.keyboard.press('Enter');
  await page.locator('#pdfIndexStatus').getByRole('button', { name: 'Recognize Scanned PDFs' }).click();
  await expect.poll(async () => (await page.evaluate(() => window.api.search('Scanned workflow evidence'))).attachmentMatches?.length || 0, { timeout: 20000 }).toBe(1);
  const result = (await page.evaluate(() => window.api.search('Scanned workflow evidence'))).attachmentMatches[0];
  expect(result.attachment).toMatchObject({ page: 1, source: 'ocr' });
  expect(result.explanation).toContain('(OCR)');
  await expect(page.locator('#pdfIndexStatus')).toContainText('scan.pdf — Searchable');
  await page.keyboard.press('Escape');
});

test('PDF and image OCR attachment search survive a full process restart', async ({ appContext }) => {
  const attachmentDirectory = path.join(appContext.attachmentsDir, 'home');
  await fs.mkdir(attachmentDirectory, { recursive: true });
  await fs.writeFile(path.join(attachmentDirectory, 'restart.pdf'), pdfFixture(['Persistent PDF restart sentinel']));
  const canvas = createCanvas(1200, 220);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 1200, 220);
  context.fillStyle = 'black';
  context.font = '48px Arial';
  context.fillText('Persistent image recognition', 40, 110);
  await fs.writeFile(path.join(attachmentDirectory, 'restart.png'), canvas.toBuffer('image/png'));
  context.fillStyle = 'white';
  context.fillRect(0, 0, 1200, 220);
  context.fillStyle = 'black';
  context.fillText('Persistent scanned recognition', 40, 110);
  await fs.writeFile(path.join(attachmentDirectory, 'scanned.pdf'), scannedPdfFixture(canvas.toBuffer('image/jpeg'), 1200, 220));
  const launch = () => electron.launch({
    ...(process.env.NOTES_AT_WORK_TEST_EXECUTABLE ? { executablePath: process.env.NOTES_AT_WORK_TEST_EXECUTABLE } : {}),
    args: process.env.NOTES_AT_WORK_TEST_EXECUTABLE ? [] : [path.join(__dirname, '..')],
    env: { ...process.env, APPDATA: appContext.appDataRoot, LOCALAPPDATA: appContext.appDataRoot,
      NOTES_AT_WORK_CONFIG_PATH: appContext.configPath, NOTES_AT_WORK_CAPTURE_SHORTCUT: 'Control+Alt+Shift+F12' }
  });
  for (let run = 0; run < 2; run++) {
    const app = await launch();
    try {
      const window = await app.firstWindow();
      await expect.poll(async () => window.evaluate(async () => window.api ? (await window.api.search('Persistent PDF restart sentinel')).attachmentMatches?.length || 0 : 0)).toBe(1);
      await expect.poll(async () => window.evaluate(async () => (await window.api.search('Persistent image recognition')).attachmentMatches?.length || 0), { timeout: 20000 }).toBe(1);
      const image = await window.evaluate(async () => (await window.api.search('Persistent image recognition')).attachmentMatches[0]);
      expect(image.attachment).toMatchObject({ source: 'ocr', kind: 'image' });
      if (run === 0) {
        await expect.poll(async () => (await window.evaluate(() => window.api.getPdfIndexStatus())).find(entry => entry.name === 'scanned.pdf')?.status).toBe('needs-ocr');
        await window.evaluate(() => window.api.recognizePdfScans());
      }
      await expect.poll(async () => window.evaluate(async () => (await window.api.search('Persistent scanned recognition')).attachmentMatches?.length || 0), { timeout: 20000 }).toBe(1);
      expect((await window.evaluate(async () => (await window.api.search('Persistent scanned recognition')).attachmentMatches[0])).attachment).toMatchObject({ source: 'ocr', page: 1 });
      await expect.poll(async () => {
        try { return JSON.parse(await fs.readFile(path.join(appContext.indexesDir, 'pdf-attachments.json'), 'utf8')).documents.every(entry => entry.status === 'ready') ? 'ready' : 'pending'; }
        catch { return null; }
      }).toBe('ready');
    } finally { await app.close(); }
  }
});

test('PDF status distinguishes searchable, scanned, and failed attachments and allows retry', async ({ page, createNote }) => {
  const note = await createNote('PDF Status', 'Owner');
  for (const [name, bytes] of [['text.pdf', pdfFixture(['Searchable status text'])], ['scan.pdf', pdfFixture([''])], ['broken.pdf', Buffer.from('invalid PDF')]]) {
    await page.evaluate(({ notePath, name, data }) => window.api.attachFile(notePath, name, data), { notePath: note.path, name, data: bytes.toString('base64') });
  }
  await expect.poll(async () => (await page.evaluate(() => window.api.getPdfIndexStatus())).filter(entry => entry.status !== 'processing').length).toBe(3);
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill('Attachment Indexing Status');
  await page.keyboard.press('Enter');
  const dialog = page.locator('#pdfIndexStatus');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('text.pdf — Searchable');
  await expect(dialog).toContainText('scan.pdf — Needs OCR');
  await expect(dialog).toContainText('broken.pdf — Failed');
  await dialog.getByRole('button', { name: 'Retry Failed Attachments' }).click();
  await expect(dialog).toContainText('broken.pdf — Failed');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect((await page.evaluate(() => window.api.search('Searchable status text'))).attachmentMatches).toHaveLength(1);
});

test('PDF attachment text appears in global search with its page and opens that PDF', async ({ page, electronApp, createNote }) => {
  const note = await createNote('PDF Parent', 'Parent reference without the attachment phrase.');
  const bytes = pdfFixture(['First page text', 'Unique PDF sentinel phrase']);
  const attached = await page.evaluate(({ notePath, data }) => window.api.attachFile(notePath, 'source.pdf', data), { notePath: note.path, data: bytes.toString('base64') });
  expect(attached.error).toBeUndefined();
  await expect.poll(async () => (await page.evaluate(() => window.api.search('"Unique PDF sentinel"'))).attachmentMatches?.length || 0).toBe(1);
  const filtered = await page.evaluate(() => window.api.search('"Unique PDF sentinel" title:missing'));
  expect(filtered.attachmentMatches).toHaveLength(0);
  await page.keyboard.press('Control+k');
  await page.locator('#globalSearchInput').fill('"Unique PDF sentinel" title:"PDF Parent"');
  await expect(page.locator('#globalSearchResults .search-result-item')).toHaveCount(1);
  await expect(page.locator('#globalSearchResults')).toContainText('source.pdf — page 2');
  await page.keyboard.press('Enter');
  await expect.poll(() => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some(window => window.webContents.getURL().includes('source.pdf#page=2')))).toBe(true);
  await electronApp.evaluate(({ BrowserWindow }) => {
    const viewer = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('source.pdf#page=2'));
    viewer.destroy();
  });
});

test('PDF search refreshes after external attachment replacement and deletion', async ({ page, appContext, createNote }) => {
  const note = await createNote('PDF Changes', 'Owner note');
  const attached = await page.evaluate(({ notePath, data }) => window.api.attachFile(notePath, 'changing.pdf', data), {
    notePath: note.path, data: pdfFixture(['Original attachment sentinel']).toString('base64')
  });
  await expect.poll(async () => (await page.evaluate(() => window.api.search('Original attachment sentinel'))).attachmentMatches?.length || 0).toBe(1);
  const file = path.join(appContext.collectionRoot, attached.path);
  await fs.writeFile(file, pdfFixture(['Replacement attachment phrase with different text']));
  await expect.poll(async () => (await page.evaluate(() => window.api.search('Replacement attachment phrase'))).attachmentMatches?.length || 0).toBe(1);
  expect((await page.evaluate(() => window.api.search('Original attachment sentinel'))).attachmentMatches).toHaveLength(0);
  await fs.unlink(file);
  await expect.poll(async () => (await page.evaluate(() => window.api.search('Replacement attachment phrase'))).attachmentMatches?.length || 0).toBe(0);
});
