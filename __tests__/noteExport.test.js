const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { buildNoteExport } = require('../src/noteExport');

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'note-export-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
const build = input => buildNoteExport({ collectionRoot: root, notePath: 'data/notes/example.md', title: 'Example', ...input });

test('portable HTML embeds collection images and labels internal references', async () => {
  await fs.mkdir(path.join(root, 'data/attachments/example'), { recursive: true });
  await fs.writeFile(path.join(root, 'data/attachments/example/picture.png'), Buffer.from([137, 80, 78, 71]));
  const result = await build({ content: '# Section\n\n![Picture](data/attachments/example/picture.png)\n\n[Other](other.md) [[Wiki Note]] [External](https://example.com)\n\n```md\n[[Code stays literal]]\n```' });
  expect(result.html).toContain('data:image/png;base64,iVBORw==');
  expect(result.html).toContain('id="section"');
  expect(result.html).toContain('data-note-reference="other.md"');
  expect(result.html).not.toContain('href="other.md"');
  expect(result.html).toContain('Wiki Note <small>(note reference)</small>');
  expect(result.html).toContain('[[Code stays literal]]');
  expect(result.html).toContain('href="https://example.com"');
  expect(result.html).not.toContain(root);
  expect(result.warnings).toHaveLength(1);
});

test('exports escape title/raw HTML and never read images outside the collection or fetch remote images', async () => {
  const result = await build({ title: '<script>alert(1)</script>', content: '<script>evil()</script>\n\n![Remote](https://example.com/image.png) ![Outside](../../../../outside.png)\n\n# Duplicate\n\n# Duplicate' });
  expect(result.html).not.toContain('<script>');
  expect(result.html).toContain('&lt;script&gt;');
  expect(result.html).toContain('[Image: Remote]');
  expect(result.html).toContain('[Image: Outside]');
  expect(result.html).not.toContain('<img');
  expect(result.html).toContain('id="duplicate-2"');
  expect(result.warnings).toHaveLength(2);
});
