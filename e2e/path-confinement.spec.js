const fs = require('fs').promises;
const path = require('path');
const { test, expect } = require('./fixtures');

test('notes outside the collection cannot be read or changed', async ({ page, appContext }) => {
  const outside = path.join(appContext.root, 'outside.md');
  const original = '---\ntitle: Outside\n---\nOutside text';
  await fs.writeFile(outside, original);
  const attempts = [
    '../outside.md',
    '..\\outside.md',
    'data/notes/../../../outside.md',
    'data\\notes/..\\../..\\outside.md',
    '%2e%2e/outside.md',
    outside,
    '\\\\localhost\\share\\outside.md',
    'data/notes/home.md\0'
  ];

  const results = await page.evaluate(async paths => {
    const calls = {
      read: p => window.api.readNote(p),
      save: p => window.api.saveNote(p, 'Changed'),
      rename: p => window.api.renameNote(p, 'Renamed'),
      remove: p => window.api.deleteNote(p),
      toggle: p => window.api.toggleTask(p, 1, true),
      restore: p => window.api.restoreNoteRevision(p, 'any')
    };
    const all = [];
    for (const [name, call] of Object.entries(calls)) {
      for (const notePath of paths) {
        const outcome = await Promise.resolve().then(() => call(notePath)).catch(error => ({ error: error.message }));
        all.push({ name, notePath, failed: !outcome || Boolean(outcome.error) || outcome.ok === false, text: JSON.stringify(outcome) });
      }
    }
    return all;
  }, attempts);
  expect(results.filter(result => !result.failed)).toEqual([]);
  expect(results.filter(result => result.text?.includes('Outside text'))).toEqual([]);

  const server = await page.evaluate(() => window.api.startMcpServer());
  const callTool = async (name, args) => {
    const response = await fetch(server.mcpUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${server.authToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
    });
    return response.text();
  };
  for (const notePath of attempts) {
    const text = await callTool('fetch_note', { path: notePath });
    expect(text).toContain('"error"');
    expect(text).not.toContain('Outside text');
  }
  const added = await callTool('add_note', { title: '../../../escaped', content: 'x' });
  expect(added).toContain('data/notes/');

  expect(await fs.readFile(outside, 'utf8')).toBe(original);
  expect((await fs.readdir(appContext.root)).sort()).toEqual(['appdata', 'collection', 'config.json', 'outside.md']);
});
