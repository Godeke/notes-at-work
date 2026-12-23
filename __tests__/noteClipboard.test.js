const { buildNoteClipboard } = require('../src/noteClipboard');

test('copies structural formatting with exact Markdown fallback', () => {
  const source = '# Heading\n\n**Bold** and *italic*\n\n- First\n- Second\n\n```js\nconst x = 1;\nconst y = 2;\n```\n\n| A | B |\n| :--- | ---: |\n| 1 | 2 |\n';
  const copied = buildNoteClipboard(source);
  expect(copied.text).toBe(source);
  expect(copied.html).toContain('<h1>Heading</h1>');
  expect(copied.html).toContain('<strong>Bold</strong>');
  expect(copied.html).toContain('<em>italic</em>');
  expect(copied.html).toContain('<ul>');
  expect(copied.html).toContain('white-space:pre-wrap');
  expect(copied.html).toContain('const x = 1;\nconst y = 2;');
  expect(copied.html).toContain('text-align:right');
});

test('escapes active HTML and code while retaining literal app links', () => {
  const copied = buildNoteClipboard('<script>alert(1)</script>\n\n[[Private Note]]\n\n[Bad](javascript:alert(1))\n\n```html\n<img src=x onerror=alert(1)>\n```');
  expect(copied.html).not.toContain('<script>');
  expect(copied.html).not.toContain('href="javascript:');
  expect(copied.html).not.toContain('<img src=x');
  expect(copied.html).toContain('[[Private Note]]');
});

test('supports empty notes and rejects oversized rendering before copying', () => {
  expect(buildNoteClipboard('')).toEqual({ html: '', text: '' });
  expect(() => buildNoteClipboard('x'.repeat(1_000_001))).toThrow('too large');
  expect(() => buildNoteClipboard(null)).toThrow('must be text');
});

test('renders the assessed tokens without parsing twice', () => {
  const parse = jest.spyOn(require('markdown-it').prototype, 'parse');
  try {
    const copied = buildNoteClipboard('[example][id]\n\n[id]: https://example.com');
    expect(copied.html).toContain('href="https://example.com"');
    expect(parse).toHaveBeenCalledTimes(1);
  } finally {
    parse.mockRestore();
  }
});
