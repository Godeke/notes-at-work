const FileManager = require('../src/fileManager');
const IndexManager = require('../src/indexManager');
const SlugManager = require('../src/slugManager');
const fs = require('fs').promises;
const path = require('path');

describe('Integration: create note updates index', () => {
  const base = path.join(process.cwd(), 'tmp-create');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  let fm, im, sm;

  beforeAll(async () => {
    fm = new FileManager({ notes_directory: notes, attachments_directory: path.join(base,'attachments') });
    im = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    sm = new SlugManager(notes);
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  test('create note then rebuild indexes includes note', async () => {
    const slug = await sm.ensureUniqueSlug(sm.slugify('My Test Note'));
    const file = await fm.createNoteWithSlug('My Test Note', slug, 'Hello world content');
    await im.rebuildIndexes();
    const titleResults = im.searchByTitle('my-test-note');
    expect(titleResults.some(p => p.endsWith(`${slug}.md`))).toBe(true);
    const contentResults = im.searchByContent('hello');
    expect(contentResults.some(p => p.endsWith(`${slug}.md`))).toBe(true);
  });
});
