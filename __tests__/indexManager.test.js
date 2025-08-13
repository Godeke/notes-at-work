const IndexManager = require('../src/indexManager');
const fs = require('fs').promises;
const path = require('path');

describe('IndexManager', () => {
  const base = path.join(process.cwd(), 'tmp-index');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  let im;

  beforeAll(async () => {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    // create two notes
    await fs.writeFile(path.join(notes, 'a.md'), '---\ntitle: A\n---\nThis is project content');
    await fs.writeFile(path.join(notes, 'b.md'), '---\ntitle: B\n---\nSprint planning for project');
    im = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  test('rebuildIndexes builds title and content indexes', async () => {
    await im.rebuildIndexes();
    expect(Object.keys(im.titleIndex).length).toBe(2);
    expect(im.contentIndex['project']).toBeDefined();
    expect(im.contentIndex['sprint']).toBeDefined();
  });

  test('searchByTitle finds by slug', () => {
    const results = im.searchByTitle('a');
    expect(results.length).toBeGreaterThan(0);
  });

  test('searchByContent partial matches', () => {
    const results = im.searchByContent('proj');
    expect(results.length).toBeGreaterThan(0);
  });
});
