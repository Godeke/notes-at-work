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
    expect(im.searchPostingsVersion).toBeGreaterThan(0);
    expect(im.contentIndex['project']).toBeDefined();
    expect(im.contentIndex['sprint']).toBeDefined();
    expect(im.searchDocuments.a).toEqual(
      expect.objectContaining({
        title: 'A',
        path: expect.stringContaining('a.md'),
        fields: expect.objectContaining({
          titleTerms: expect.arrayContaining(['a']),
          bodyTerms: expect.arrayContaining(['project', 'content'])
        })
      })
    );
    expect(im.searchPostings.body.project).toEqual(expect.arrayContaining([expect.stringContaining('a.md')]));
  });

  test('searchByTitle finds by slug', () => {
    const results = im.searchByTitle('a');
    expect(results.length).toBeGreaterThan(0);
  });

  test('searchByContent partial matches', () => {
    const results = im.searchByContent('proj');
    expect(results.length).toBeGreaterThan(0);
  });

  test('rebuildIndexes extracts markdown tasks and incomplete task groups', async () => {
    await fs.writeFile(
      path.join(notes, 'tasks.md'),
      '---\ntitle: Tasks\n---\n- [ ] open item\n- [x] closed item\n1. [ ] numbered item'
    );

    await im.rebuildIndexes();

    expect(im.taskIndex.tasks).toEqual([
      expect.objectContaining({ line: 0, checked: false, text: 'open item' }),
      expect.objectContaining({ line: 1, checked: true, text: 'closed item' }),
      expect.objectContaining({ line: 2, checked: false, text: 'numbered item' })
    ]);

    expect(im.getIncompleteTasks()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          slug: 'tasks',
          tasks: [
            expect.objectContaining({ line: 0, text: 'open item' }),
            expect.objectContaining({ line: 2, text: 'numbered item' })
          ]
        })
      ])
    );
    expect(im.searchDocuments.tasks.fields.taskTerms).toEqual(
      expect.arrayContaining(['open', 'item', 'closed', 'numbered'])
    );
  });
});
