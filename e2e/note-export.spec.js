const fs = require('fs').promises;
const path = require('path');
const { test, expect } = require('./fixtures');

async function exportCommand(page, format) {
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill(`Export Note as ${format}`);
  await page.keyboard.press('Enter');
}

test('HTML and PDF commands export current Markdown through the save dialog', async ({ page, electronApp, appContext, createNote }, testInfo) => {
  await createNote('Export Example', '# Section\n\n**Bold** and a [web link](https://example.com).\n\n| A | B |\n|---|---|\n| One | Two |\n\n```js\nconst example = 42;\n```');
  await page.evaluate(() => window.api.uiOpenNote('export-example'));
  await page.locator('#editor .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nCurrent editor text');
  const html = path.join(appContext.root, 'example.html');
  await electronApp.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, html);
  await exportCommand(page, 'HTML');
  await expect(page.locator('#autosaveStatus')).toHaveText('Note exported');
  const exported = await fs.readFile(html, 'utf8');
  expect(exported).toContain('<strong>Bold</strong>');
  expect(exported).toContain('Current editor text');
  expect(exported).not.toContain('created_at:');
  const pdf = path.join(appContext.root, 'example.pdf');
  await electronApp.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, pdf);
  await exportCommand(page, 'PDF');
  await expect.poll(() => fs.readFile(pdf).then(bytes => bytes.subarray(0, 5).toString(), () => '')).toBe('%PDF-');
  await expect(page.locator('#autosaveStatus')).toHaveText('Note exported');
  await fs.copyFile(pdf, testInfo.outputPath('example.pdf'));
  await fs.copyFile(html, testInfo.outputPath('example.html'));
  await expect(page.locator('#editor .cm-content')).toContainText('Current editor text');
});

test('canceling export leaves the note and editor unchanged', async ({ page, electronApp, createNote, readCollectionNote }) => {
  const note = await createNote('Canceled Export', 'Keep this Markdown');
  await page.evaluate(() => window.api.uiOpenNote('canceled-export'));
  const before = await readCollectionNote(note.path);
  await electronApp.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => ({ canceled: true }); });
  await exportCommand(page, 'HTML');
  await expect(page.locator('#commandPaletteModal')).toBeHidden();
  expect(await readCollectionNote(note.path)).toBe(before);
  await expect(page.locator('#editor .cm-content')).toContainText('Keep this Markdown');
});

test('export rejects the wrong extension and recovers after a write failure', async ({ page, electronApp, appContext, createNote, readCollectionNote }) => {
  const note = await createNote('Export Failure', 'Preserve the source');
  await page.evaluate(() => window.api.uiOpenNote('export-failure'));
  const before = await readCollectionNote(note.path);
  await electronApp.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, note.absolutePath);
  await exportCommand(page, 'HTML');
  await expect(page.locator('#autosaveStatus')).toContainText('Choose a .html filename');
  expect(await readCollectionNote(note.path)).toBe(before);
  const missing = path.join(appContext.root, 'nonexistent', 'export.html');
  await electronApp.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, missing);
  await exportCommand(page, 'HTML');
  await expect(page.locator('#autosaveStatus')).toContainText('Export failed');
  await expect(page.locator('#editor .cm-content')).toContainText('Preserve the source');
  const recovered = path.join(appContext.root, 'recovered.html');
  await electronApp.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, recovered);
  await exportCommand(page, 'HTML');
  await expect(page.locator('#autosaveStatus')).toHaveText('Note exported');
  expect(await fs.readFile(recovered, 'utf8')).toContain('Preserve the source');
  expect(await readCollectionNote(note.path)).toBe(before);
});

test('PDF export includes collection images and long document sections', async ({ page, electronApp, appContext, createNote }, testInfo) => {
  const imageBase64 = await electronApp.evaluate(({ nativeImage }) => {
    const bytes = Buffer.alloc(320 * 120 * 4);
    for (let pixel = 0; pixel < 320 * 120; pixel += 1) {
      bytes[pixel * 4] = 180;
      bytes[pixel * 4 + 1] = Math.floor(pixel / 320) < 60 ? 120 : 190;
      bytes[pixel * 4 + 2] = 40;
      bytes[pixel * 4 + 3] = 255;
    }
    return nativeImage.createFromBitmap(bytes, { width: 320, height: 120 }).toPNG().toString('base64');
  });
  const imagePath = path.join(appContext.attachmentsDir, 'export-long', 'chart.png');
  await fs.mkdir(path.dirname(imagePath), { recursive: true });
  await fs.writeFile(imagePath, Buffer.from(imageBase64, 'base64'));
  const paragraph = 'A portable document keeps its text, image, and layout available away from the original collection. '.repeat(6);
  const content = Array.from({ length: 8 }, (_, index) => `## Section ${index + 1}\n\n${paragraph}\n\n![Embedded chart](data/attachments/export-long/chart.png)\n\n| Field | Value |\n|---|---|\n| Section | ${index + 1} |\n\n\`\`\`js\nconst section = ${index + 1};\n\`\`\`\n`).join('\n') + '\n## Final section\n\nEND OF EXPORTED DOCUMENT';
  await createNote('Long Export', content);
  await page.evaluate(() => window.api.uiOpenNote('long-export'));
  const output = path.join(appContext.root, 'long.pdf');
  await electronApp.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, output);
  await exportCommand(page, 'PDF');
  await expect(page.locator('#autosaveStatus')).toHaveText('Note exported');
  expect((await fs.readFile(output)).subarray(0, 5).toString()).toBe('%PDF-');
  await fs.copyFile(output, testInfo.outputPath('long.pdf'));
  const html = path.join(appContext.root, 'long.html');
  await electronApp.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, html);
  await exportCommand(page, 'HTML');
  await expect.poll(() => fs.readFile(html, 'utf8').then(text => text.includes('data:image/png;base64,'), () => false)).toBe(true);
  await fs.copyFile(html, testInfo.outputPath('long.html'));
});

test('PDF export explains missing images and collection references', async ({ page, electronApp, appContext, createNote }, testInfo) => {
  await createNote('Export Details', '![Missing image](data/attachments/missing.png)\n\n![Remote image](https://example.com/image.png)\n\n[Other note](other.md) and [[Wiki Note]]');
  await page.evaluate(() => window.api.uiOpenNote('export-details'));
  const output = path.join(appContext.root, 'details.pdf');
  await electronApp.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, output);
  await exportCommand(page, 'PDF');
  await expect(page.locator('#autosaveStatus')).toContainText('Exported with 3 detail(s)');
  await expect.poll(() => fs.readFile(output).then(bytes => bytes.subarray(0, 5).toString(), () => '')).toBe('%PDF-');
  await fs.copyFile(output, testInfo.outputPath('details.pdf'));
});
