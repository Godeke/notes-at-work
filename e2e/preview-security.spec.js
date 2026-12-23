const fs = require('fs').promises;
const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('./fixtures');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('the preview loads attachment images and nothing else', async ({ page, appContext, createNote }) => {
  const outside = path.join(appContext.root, 'outside.png');
  await fs.writeFile(outside, PNG);
  await fs.mkdir(path.join(appContext.attachmentsDir, 'pictures'));
  await fs.writeFile(path.join(appContext.attachmentsDir, 'pictures', 'my photo.png'), PNG);

  const outsidePath = pathToFileURL(outside).pathname;
  const fromRoot = outsidePath.replace(/^\/[A-Za-z]:\//, '');
  const pageDepth = await page.evaluate(() => location.pathname.split('/').length);
  const blocked = {
    relative: '../'.repeat(pageDepth) + fromRoot,
    rooted: outsidePath,
    share: `//localhost/C$/${fromRoot}`,
    traversal: 'data/attachments/../../../outside.png',
    encoded: 'data/attachments/%2e%2e/%2e%2e/%2e%2e/outside.png',
    remote: 'https://example.invalid/x.png'
  };
  const requested = [];
  page.on('request', request => requested.push(request.url()));
  await createNote('Pictures', [
    '![inside](data/attachments/pictures/my%20photo.png)',
    `![embedded](data:image/png;base64,${PNG.toString('base64')})`,
    ...Object.entries(blocked).map(([name, source]) => `![${name}](${source})`)
  ].join('\n\n'));
  await page.evaluate(() => window.api.uiOpenNote('pictures'));

  const preview = page.locator('#preview');
  await expect(preview.locator('.blocked-local-media')).toHaveCount(Object.keys(blocked).length);
  await expect(preview.locator('img')).toHaveCount(2);
  await expect.poll(() => preview.locator('img').evaluateAll(images => images.map(image => image.naturalWidth))).toEqual([1, 1]);
  expect(requested.filter(url => !/^(data:|notes-media:)/.test(url))).toEqual([]);

  // The page policy is a second barrier if a future change skips the check above.
  const loaded = await page.evaluate(source => new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = source;
  }), pathToFileURL(outside).href);
  expect(loaded).toBe(false);
});

test('inserting an image preserves literal percent escapes in its filename', async ({ page, createNote }) => {
  await createNote('Literal Percent', 'Image');
  await page.evaluate(() => window.api.uiOpenNote('literal-percent'));
  await page.locator('#filePicker').setInputFiles({ name: 'chart%20final.png', mimeType: 'image/png', buffer: PNG });
  const image = page.locator('#preview img');
  await expect(image).toHaveAttribute('src', 'notes-media://attachments/literal-percent/chart%2520final.png');
  await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBe(1);
});

const heavyNotes = {
  brackets: '['.repeat(60000),
  emphasis: '*a **b '.repeat(30000),
  backticks: Array.from({ length: 900 }, (_, index) => `${'`'.repeat(index + 1)}a`).join(' '),
  fences: Array(200).fill('```js\nconst a = 1;\n```').join('\n\n'),
  quotes: `${'>'.repeat(5000)}a`,
  prose: 'word '.repeat(190000),
  diagram: `\`\`\`mermaid\ngraph TD;\n${Array.from({ length: 700 }, (_, index) => `N${index}-->N${(index * 7 + 3) % 700};`).join('\n')}\n\`\`\``,
  limited: Array(60).fill('~~~mermaid\ngraph TD; A-->B;\n~~~').join('\n\n')
};

test('heavy notes leave the app responsive', async ({ page, appContext }) => {
  for (const [name, body] of Object.entries(heavyNotes)) {
    await fs.writeFile(path.join(appContext.notesDir, `heavy-${name}.md`), `---\ntitle: Heavy ${name}\n---\n${body}`);
  }
  await page.evaluate(() => window.api.rebuildIndexes());
  const freezes = {};
  for (const name of Object.keys(heavyNotes)) {
    freezes[name] = await page.evaluate(async slug => {
      let longest = 0;
      let last = performance.now();
      const timer = setInterval(() => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
      }, 5);
      await window.api.uiOpenNote(slug);
      await new Promise(resolve => setTimeout(resolve, 1200));
      clearInterval(timer);
      return Math.round(longest);
    }, `heavy-${name}`);
  }
  console.log(`Longest pause in ms: ${JSON.stringify(freezes)}`);
  await expect(page.locator('#preview .preview-limit-warning')).toContainText('too many Mermaid diagrams', { ignoreCase: true });
  expect(Math.max(...Object.values(freezes))).toBeLessThan(2000);
});
