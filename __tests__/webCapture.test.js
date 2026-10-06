const { buildWebCapture, fetchWebPage } = require('../src/webCapture');

test('web capture preserves Markdown and records a normalized source and unambiguous time', () => {
  const excerpt = '## Selected section\n\n- [ ] Action\n\n```js\n  const value = 1;\n```';
  const note = buildWebCapture({ title: 'A [source]', url: 'https://example.com/article?q=hello world#part', content: excerpt }, new Date('2026-10-02T12:34:56Z'));
  expect(note.title).toBe('A [source]');
  expect(note.content).toContain('# A \\[source\\]');
  expect(note.content).toContain('Source: <https://example.com/article?q=hello%20world#part>');
  expect(note.content).toContain('Captured: 2026-10-02T12:34:56.000Z');
  expect(note.content.endsWith(excerpt)).toBe(true);
});

test('page fetching validates redirects and returns bounded HTML with the final URL', async () => {
  const fetchPage = jest.fn()
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/article' } }))
    .mockResolvedValueOnce(new Response('<title>Source</title><p>Text</p>', { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  const page = await fetchWebPage('https://example.com/start', fetchPage);
  expect(page.url).toBe('https://example.com/article');
  expect(page.html).toContain('<p>Text</p>');
  expect(fetchPage.mock.calls[0][1]).toMatchObject({ credentials: 'omit', redirect: 'manual' });
  const unsafe = jest.fn().mockResolvedValue(new Response(null, { status: 302, headers: { location: 'file:///private' } }));
  await expect(fetchWebPage('https://example.com', unsafe)).rejects.toThrow('HTTP or HTTPS');
  expect(unsafe).toHaveBeenCalledTimes(1);
});

test('page fetching rejects failed, non-HTML, oversized, and redirect-loop responses', async () => {
  await expect(fetchWebPage('https://example.com', async () => new Response('Missing', { status: 404 }))).rejects.toThrow('404');
  await expect(fetchWebPage('https://example.com', async () => new Response('PDF', { headers: { 'content-type': 'application/pdf' } }))).rejects.toThrow('HTML');
  await expect(fetchWebPage('https://example.com', async () => new Response('x'.repeat(2_000_001), { headers: { 'content-type': 'text/html' } }))).rejects.toThrow('too large');
  await expect(fetchWebPage('https://example.com', async () => new Response(null, { status: 302, headers: { location: '/loop' } }))).rejects.toThrow('Too many');
});

test('invalid source protocols, credentials, and empty excerpts are rejected', () => {
  const valid = { title: 'Source', url: 'https://example.com', content: 'Excerpt' };
  for (const url of ['file:///private', 'javascript:alert(1)', 'https://user:secret@example.com', 'broken']) {
    expect(() => buildWebCapture({ ...valid, url })).toThrow();
  }
  expect(() => buildWebCapture({ ...valid, content: '  ' })).toThrow('excerpt');
  expect(() => buildWebCapture({ ...valid, title: 'Source\nInjected heading' })).toThrow('one line');
});
