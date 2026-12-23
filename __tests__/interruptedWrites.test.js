const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const NotesService = require('../src/notesService');
const { AutosaveWorkerRunner } = require('../src/autosaveWorkerRunner');

describe('interrupted saves', () => {
  let base;
  let notePath;
  let service;

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-interrupted-'));
    const data = path.join(base, 'data');
    for (const name of ['notes', 'indexes', 'attachments']) await fs.mkdir(path.join(data, name), { recursive: true });
    notePath = path.join(data, 'notes', 'draft.md');
    await fs.writeFile(notePath, '---\ntitle: Draft\n---\nOriginal body');
    service = new NotesService({
      notes_directory: path.join(data, 'notes'),
      indexes_directory: path.join(data, 'indexes'),
      attachments_directory: path.join(data, 'attachments'),
      collection_root: base,
      enable_search_enrichment: false,
      enable_search_semantics: false
    });
    await service.initialize();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(base, { recursive: true, force: true });
  });

  const task = (bodyContent) => ({
    settings: { ...service.settings, collection_root: base },
    indexState: service.indexManager.serializeState(),
    relPath: 'data/notes/draft.md',
    bodyContent
  });
  const tempFiles = async (folder) => (await fs.readdir(folder)).filter(name => name.startsWith('.tmp-'));

  test('a save fails visibly when its worker is stopped, and the next save works', async () => {
    const runner = new AutosaveWorkerRunner();
    try {
      await runner.run(task('First save'));
      const interrupted = runner.run(task('Interrupted save'));
      const stopped = runner.worker.terminate();
      await expect(interrupted).rejects.toThrow('Autosave worker exited');
      await stopped;

      // The note holds one complete version, never a partial one.
      const { content } = await service.fileManager.readNote(notePath);
      expect(['First save', 'Interrupted save']).toContain(content);

      const { result } = await runner.run(task('Save after restart'));
      expect(result.ok).toBe(true);
      expect((await service.fileManager.readNote(notePath)).content).toBe('Save after restart');
    } finally {
      await runner.close();
    }
  });

  test.each([
    ['writeFile', 'the disk fills up partway'],
    ['rename', 'the finished file cannot be swapped in']
  ])('keeps the old note and index when %s fails because %s', async (method) => {
    const indexes = service.settings.indexes_directory;
    const indexPath = path.join(indexes, 'example.json');
    await fs.writeFile(indexPath, '{"old":true}');
    const originalNote = await fs.readFile(notePath, 'utf8');
    const realWrite = fs.writeFile;
    jest.spyOn(fs, method).mockImplementation(async (target) => {
      if (method === 'writeFile') await realWrite(target, 'partial');
      throw Object.assign(new Error('disk problem'), { code: 'ENOSPC' });
    });

    await expect(service.fileManager.writeFileSafely(notePath, 'New body')).rejects.toThrow('disk problem');
    await expect(service.indexManager.writeJsonIfChanged('example.json', { old: false })).rejects.toThrow('disk problem');
    await expect(service.indexManager.searchIndexStore.writeJson('example.json', { old: false })).rejects.toThrow('disk problem');
    jest.restoreAllMocks();

    expect(await fs.readFile(notePath, 'utf8')).toBe(originalNote);
    expect(await fs.readFile(indexPath, 'utf8')).toBe('{"old":true}');
    expect(await tempFiles(path.dirname(notePath))).toEqual([]);
    expect(await tempFiles(indexes)).toEqual([]);
  });

  test('a damaged index file is rebuilt from the notes on the next start', async () => {
    await fs.writeFile(path.join(service.settings.indexes_directory, 'search_documents.json'), '{"draft": {"ti');
    const restarted = new NotesService(service.settings);
    await restarted.initialize();
    await restarted.ensureIndexHealth();
    expect(restarted.indexManager.serializeState().searchDocuments.draft.plainContent).toContain('Original body');
  });
});
