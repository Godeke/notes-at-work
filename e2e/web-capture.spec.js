const { test, expect } = require('./fixtures');
const http = require('http');

async function openCapture(page) {
  await page.keyboard.press('Control+p');
  await page.locator('#commandPaletteInput').fill('Capture Web Excerpt');
  await page.keyboard.press('Enter');
  await expect(page.locator('#webCaptureModal')).toBeVisible();
}

test('web excerpts create searchable Markdown notes with source details', async ({ page, readCollectionNote }) => {
  await openCapture(page);
  await page.locator('#webCaptureTitle').fill('Captured Web Source');
  await page.locator('#webCaptureUrl').fill('https://example.com/article#section');
  await page.locator('#webCaptureContent').fill('## Useful excerpt\n\n- [ ] Captured action\n\nOriginal formatting.');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('#webCaptureModal')).toBeHidden();
  await expect(page.locator('#noteTitle')).toHaveText('Captured Web Source');
  const state = await page.evaluate(() => window.api.uiGetState());
  const file = await readCollectionNote(state.currentPath);
  expect(file).toContain('Source: <https://example.com/article#section>');
  expect(file).toMatch(/Captured: \d{4}-\d{2}-\d{2}T/);
  expect(file).toContain('## Useful excerpt\n\n- [ ] Captured action');
  const search = await page.evaluate(() => window.api.search('"Captured action"'));
  expect(JSON.stringify(search)).toContain('captured-web-source');
});

test('full-page capture follows redirects, converts inert HTML, and allows review before saving', async ({ page, readCollectionNote }) => {
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push(request.url);
    if (request.url === '/start') { response.writeHead(302, { location: '/article' }); response.end(); return; }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<title>Fetched Article</title><nav>Navigation noise</nav><article><h1>Useful article</h1><p>A <strong>bold</strong> introduction with <a href="/reference">reference</a>.</p><ol start="4"><li>Fourth</li><li>Fifth</li></ol><pre><code>const first = 1;\n\n\n  const second = 2;</code></pre><table><tr><th>Name</th><th>Value</th></tr><tr><td>Example</td><td>42</td></tr></table><img src="/image.png" alt="Source image"><script>window.capturedPageScript = true;</script><a href="javascript:alert(1)">Unsafe target</a></article>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const before = (await page.evaluate(() => window.api.listNotes())).notes.length;
    await page.keyboard.press('Control+p');
    await page.locator('#commandPaletteInput').fill('Capture Web Page');
    await page.keyboard.press('Enter');
    await expect(page.locator('#webCaptureModal')).toBeVisible();
    await page.locator('#webCaptureUrl').fill(`${base}/start`);
    await page.locator('#webCaptureLoad').click();
    await expect(page.locator('#webCaptureStatus')).toContainText('Review and edit');
    await expect(page.locator('#webCaptureTitle')).toHaveValue('Fetched Article');
    await expect(page.locator('#webCaptureUrl')).toHaveValue(`${base}/article`);
    const markdown = await page.locator('#webCaptureContent').inputValue();
    expect(markdown).toContain('**bold**');
    expect(markdown).toContain(`[reference](${base}/reference)`);
    expect(markdown).toContain('4. Fourth');
    expect(markdown).toContain('5. Fifth');
    expect(markdown).toContain('const first = 1;\n\n\n  const second = 2;');
    expect(markdown).toContain('| Example | 42 |');
    expect(markdown).not.toContain('Navigation noise');
    expect(markdown).not.toContain('javascript:');
    expect(markdown).not.toContain('capturedPageScript');
    expect(await page.evaluate(() => window.capturedPageScript)).toBeUndefined();
    expect(requests).toEqual(['/start', '/article']);
    expect((await page.evaluate(() => window.api.listNotes())).notes.length).toBe(before);
    await page.locator('#webCaptureContent').fill(`${markdown}\n\nReviewed annotation`);
    await page.locator('#webCaptureSave').click();
    await expect(page.locator('#noteTitle')).toHaveText('Fetched Article');
    const state = await page.evaluate(() => window.api.uiGetState());
    expect(await readCollectionNote(state.currentPath)).toContain('Reviewed annotation');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('failed page requests preserve the existing excerpt for retry', async ({ page }) => {
  const server = http.createServer((request, response) => { response.writeHead(503); response.end('Unavailable'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await openCapture(page);
    await page.locator('#webCaptureContent').fill('Keep this existing excerpt');
    await page.locator('#webCaptureUrl').fill(`http://127.0.0.1:${server.address().port}/missing`);
    await page.locator('#webCaptureLoad').click();
    await expect(page.locator('#webCaptureStatus')).toContainText('503');
    await expect(page.locator('#webCaptureContent')).toHaveValue('Keep this existing excerpt');
    await expect(page.locator('#webCaptureLoad')).toBeEnabled();
    await page.keyboard.press('Escape');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('invalid sources retain the excerpt and Escape cancels without creating a note', async ({ page }) => {
  const before = (await page.evaluate(() => window.api.listNotes())).notes.length;
  await openCapture(page);
  await page.locator('#webCaptureTitle').fill('Invalid Source');
  await page.locator('#webCaptureUrl').fill('https://user:secret@example.com');
  await page.locator('#webCaptureContent').fill('Retained excerpt');
  await page.locator('#webCaptureSave').click();
  await expect(page.locator('#webCaptureStatus')).toContainText('without embedded credentials');
  await expect(page.locator('#webCaptureContent')).toHaveValue('Retained excerpt');
  await page.keyboard.press('Escape');
  await expect(page.locator('#webCaptureModal')).toBeHidden();
  expect((await page.evaluate(() => window.api.listNotes())).notes.length).toBe(before);
});
