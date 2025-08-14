const IndexManager = require('../src/indexManager');
const FileManager = require('../src/fileManager');
const fs = require('fs').promises;
const path = require('path');

describe('IndexManager backlinks persistence', () => {
  const base = path.join(process.cwd(), 'tmp-backlinks-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  let fileManager, indexManager;

  beforeAll(async () => {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    fileManager = new FileManager({ notes_directory: notes, attachments_directory: path.join(base, 'attachments') });
    indexManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  test('backlinks are preserved when a note is saved', async () => {
    // Create test scenario: note-a is linked to by note-b
    await fs.writeFile(path.join(notes, 'note-a.md'), '---\ntitle: Note A\n---\nContent of note A');
    await fs.writeFile(path.join(notes, 'note-b.md'), '---\ntitle: Note B\n---\nThis links to [[note-a]]');
    
    // Initialize indexes
    await indexManager.rebuildIndexes();
    
    // Verify initial state
    const initialStats = indexManager.getLinkStats();
    expect(initialStats['note-a'].inbound).toBe(1);
    expect(initialStats['note-a'].inboundFrom).toContain('note-b');
    
    // Save note-a (the note being linked TO) with new content
    const noteAPath = path.join(notes, 'note-a.md');
    await fileManager.updateNote(noteAPath, 'Updated content of note A');
    const { metadata, content } = await fileManager.readNote(noteAPath);
    indexManager.updateNoteTokensAndLinks(noteAPath, metadata.title, content);
    await indexManager.saveIndexes();
    
    // Verify backlinks are preserved in current instance
    const statsAfterSave = indexManager.getLinkStats();
    expect(statsAfterSave['note-a'].inbound).toBe(1);
    expect(statsAfterSave['note-a'].inboundFrom).toContain('note-b');
    
    // Most importantly: verify backlinks are preserved after reload (fresh instance)
    const freshIndexManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    await freshIndexManager.loadIndexes();
    const freshStats = freshIndexManager.getLinkStats();
    expect(freshStats['note-a'].inbound).toBe(1);
    expect(freshStats['note-a'].inboundFrom).toContain('note-b');
  });

  test('link graph is not unnecessarily rebuilt on load', async () => {
    // Create and save a valid link graph
    await fs.writeFile(path.join(notes, 'test1.md'), '---\ntitle: Test 1\n---\nContent');
    await fs.writeFile(path.join(notes, 'test2.md'), '---\ntitle: Test 2\n---\nLinks to [[test1]]');
    
    await indexManager.rebuildIndexes();
    await indexManager.saveIndexes();
    
    // Create a new instance and load
    const newManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    await newManager.loadIndexes();
    
    // The link graph should be preserved exactly
    expect(newManager.linkGraph.outbound['test2']).toContain('test1');
    expect(newManager.linkGraph.inbound['test1']).toContain('test2');
  });
});
