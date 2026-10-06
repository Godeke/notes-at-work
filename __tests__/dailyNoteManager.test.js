const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const NotesService = require('../src/notesService');
const { openDailyNote } = require('../src/dailyNoteManager');

describe('daily notes', () => {
  let root;
  let service;
  const now = new Date(2026, 9, 2, 9, 5);
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'daily-notes-'));
    service = new NotesService({
      collection_root: root,
      notes_directory: path.join(root, 'notes'),
      indexes_directory: path.join(root, 'indexes'),
      attachments_directory: path.join(root, 'attachments'),
      history_directory: path.join(root, 'history')
    });
    await service.initialize();
  });
  afterEach(async () => fs.rm(root, { recursive: true, force: true }));

  test('concurrent and repeated opens reuse one note without overwriting edits', async () => {
    const results = await Promise.all([openDailyNote(service, now), openDailyNote(service, now)]);
    expect(results[0].path).toBe(results[1].path);
    expect((await service.listNotes()).notes.filter(note => note.slug === '2026-10-02')).toHaveLength(1);
    await service.updateNote(results[0].path, 'Keep my work');
    expect((await openDailyNote(service, now)).created).toBe(false);
    expect((await service.readNote(results[0].path)).content).toContain('Keep my work');
  });

  test('uses optional template only on creation and expands local variables', async () => {
    await service.createNote('Template: Daily Note', '# {{title}}\n{{date}} {{time}}\n- [ ] Task');
    const result = await openDailyNote(service, now);
    expect((await service.readNote(result.path)).content).toContain('# 2026-10-02\n2026-10-02 09:05');
    expect(service.indexManager.taskIndex['2026-10-02']).toHaveLength(1);
    expect((await openDailyNote(service, new Date(2026, 9, 3))).path).not.toBe(result.path);
  });

  test('preserves an existing unindexed date-named note', async () => {
    await service.fileManager.ensureDirs();
    const file = path.join(root, 'notes', '2026-10-02.md');
    await fs.writeFile(file, 'External content');
    expect((await openDailyNote(service, now)).created).toBe(false);
    expect(await fs.readFile(file, 'utf8')).toBe('External content');
    expect(service.indexManager.titleIndex['2026-10-02']).toBe('notes/2026-10-02.md');
  });

  test('opens independent dates concurrently across midnight', async () => {
    const results = await Promise.all([
      openDailyNote(service, now),
      openDailyNote(service, new Date(2026, 9, 3, 0, 1))
    ]);
    expect(results.map(result => result.path)).toEqual(['notes/2026-10-02.md', 'notes/2026-10-03.md']);
  });

  test('rejects ambiguous daily templates without creating a daily file', async () => {
    await service.createNote('Template: Daily Note', 'One');
    await service.createNote('Template: Daily Note', 'Two');
    await expect(openDailyNote(service, now)).rejects.toThrow('More than one');
    await expect(fs.access(path.join(root, 'notes', '2026-10-02.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
