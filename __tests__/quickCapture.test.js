const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const NotesService = require('../src/notesService');
const { saveCapture } = require('../src/quickCapture');

describe('quick capture', () => {
  let root;
  let service;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-capture-'));
    service = new NotesService({ collection_root: root, notes_directory: path.join(root, 'notes'),
      indexes_directory: path.join(root, 'indexes'), attachments_directory: path.join(root, 'attachments'),
      history_directory: path.join(root, 'history') });
    await service.initialize();
  });
  afterEach(async () => fs.rm(root, { recursive: true, force: true }));

  test('creates Inbox once and appends exact Markdown with timestamps and searchable tasks', async () => {
    const captured = '    indented code\n\n- [ ] Follow up';
    const first = await saveCapture(service, { content: captured }, new Date(2026, 9, 2, 9, 5));
    const second = await saveCapture(service, { content: 'Second capture' });
    expect(first.path).toBe(second.path);
    const note = await service.readNote(first.path);
    expect(note.metadata.title).toBe('Inbox');
    expect(note.content).toContain(`## 2026-10-02 09:05\n\n${captured}`);
    expect(note.content).toContain('Second capture');
    expect((await service.search('task:incomplete title:Inbox')).results).toHaveLength(1);
  });

  test('appends without replacing existing content and creates revision history', async () => {
    const original = await service.createNote('Project', 'Existing work');
    await saveCapture(service, { content: 'New work', target: original.path });
    expect((await service.readNote(original.path)).content).toContain('Existing work');
    expect((await service.readNote(original.path)).content).toContain('New work');
    expect((await service.listNoteHistory(original.path)).length).toBeGreaterThan(0);
  });

  test('rejects invalid targets and empty captures without creating Inbox', async () => {
    await expect(saveCapture(service, { content: '   ' })).rejects.toThrow('Enter some Markdown');
    await expect(saveCapture(service, { content: 'Text', target: '../outside.md' })).rejects.toThrow('outside');
    await expect(saveCapture(service, { content: 'Text', target: '__virtual__/incomplete-tasks.md' })).rejects.toThrow('editable');
    expect(service.indexManager.titleIndex.inbox).toBeUndefined();
  });

  test('freshness conflicts preserve concurrent external edits', async () => {
    const original = await service.createNote('Concurrent', 'Original');
    const fullPath = service.resolveCollectionNotePath(original.path).fullPath;
    const update = service.updateNote.bind(service);
    service.updateNote = async (...args) => {
      await fs.appendFile(fullPath, '\nExternal update');
      return update(...args);
    };
    await expect(saveCapture(service, { content: 'Captured draft', target: original.path })).rejects.toThrow('changed on disk');
    expect(await fs.readFile(fullPath, 'utf8')).toContain('External update');
    expect(await fs.readFile(fullPath, 'utf8')).not.toContain('Captured draft');
  });
});
