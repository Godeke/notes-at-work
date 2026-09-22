const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const NotesService = require('../src/notesService');
const { moveNoteToCollection } = require('../src/noteCollectionMover');

describe('Move notes between collections', () => {
  let root;
  let source;
  let target;
  let note;
  const buildService = async (name, layout = 'data/notes') => {
    const collection = path.join(root, name);
    const service = new NotesService({
      collection_root: collection,
      notes_directory: path.join(collection, layout),
      indexes_directory: path.join(collection, 'data/indexes'),
      attachments_directory: path.join(collection, 'data/attachments'),
      history_directory: path.join(collection, 'data/history')
    });
    await service.indexManager.ensureDirs();
    return service;
  };
  beforeEach(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-move-'));
    source = await buildService('source');
    target = await buildService('target');
    note = await source.createNote('Project', 'Original content with [[other-note]]');
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(root, { recursive: true, force: true });
  });

  test('preserves raw note metadata, attachments, history and both indexes across different layouts', async () => {
    target = await buildService('legacy-target', 'notes');
    await source.updateNote(note.path, 'Updated content ![image](data/attachments/project/picture.png)');
    const attachmentDir = path.join(source.settings.attachments_directory, note.slug);
    await fs.mkdir(attachmentDir, { recursive: true });
    await fs.writeFile(path.join(attachmentDir, 'picture.png'), Buffer.from([0, 1, 2, 3]));
    const original = await fs.readFile(path.join(source.collectionRoot, note.path));
    const revisions = await source.revisionStore.listRevisions(note.path);
    expect(revisions.length).toBeGreaterThan(0);
    const result = await moveNoteToCollection(source, target, note.path);
    expect(result.path).toBe('notes/project.md');
    expect(await fs.readFile(path.join(target.collectionRoot, result.path))).toEqual(original);
    await expect(fs.access(path.join(source.collectionRoot, note.path))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(path.join(target.settings.attachments_directory, note.slug, 'picture.png'))).toEqual(Buffer.from([0, 1, 2, 3]));
    expect(await target.revisionStore.listRevisions(result.path)).toHaveLength(revisions.length);
    const revision = await target.revisionStore.readRevision(result.path, revisions[0].revisionId);
    expect(revision.raw).toContain('Original content');
    expect((await target.revisionStore.loadManifest(result.path)).relPath).toBe(result.path);
    expect(source.indexManager.titleIndex.project).toBeUndefined();
    expect(target.indexManager.searchByContent('updated')).toContain(result.path);
    const reloaded = new NotesService(target.settings);
    await reloaded.indexManager.loadIndexes();
    expect(reloaded.indexManager.titleIndex.project).toBe(result.path);
    await expect(fs.access(source.revisionStore.getNoteHistoryDir(note.path))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('rejects a duplicate slug even in a destination subfolder without changing either note', async () => {
    await fs.mkdir(path.join(target.settings.notes_directory, 'nested'));
    const other = path.join(target.settings.notes_directory, 'nested/project.md');
    await fs.writeFile(other, 'Keep this destination note');
    await expect(moveNoteToCollection(source, target, note.path)).rejects.toThrow('already contains');
    expect(await fs.readFile(other, 'utf8')).toBe('Keep this destination note');
    await expect(fs.access(path.join(source.collectionRoot, note.path))).resolves.toBeUndefined();
  });

  test('rejects existing destination attachments without merging or deleting them', async () => {
    const directory = path.join(target.settings.attachments_directory, note.slug);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, 'keep.txt'), 'Keep');
    await expect(moveNoteToCollection(source, target, note.path)).rejects.toThrow('attachments or history');
    expect(await fs.readFile(path.join(directory, 'keep.txt'), 'utf8')).toBe('Keep');
  });

  test.each(['copy', 'index', 'unlink'])('retains the source and rolls back destination data on %s failure', async failure => {
    await source.updateNote(note.path, 'Content before failed move');
    const sourceAttachments = path.join(source.settings.attachments_directory, note.slug);
    await fs.mkdir(sourceAttachments, { recursive: true });
    await fs.writeFile(path.join(sourceAttachments, 'keep.txt'), 'Attachment');
    const original = await fs.readFile(path.join(source.collectionRoot, note.path));
    if (failure === 'copy') jest.spyOn(fs, 'copyFile').mockRejectedValueOnce(new Error('copy failed'));
    if (failure === 'index') jest.spyOn(source.indexManager, 'saveIndexes').mockRejectedValueOnce(new Error('index failed'));
    // Index persistence may call unlink for temp cleanup, so fail only removal of the source note.
    if (failure === 'unlink') {
      const unlink = fs.unlink.bind(fs);
      jest.spyOn(fs, 'unlink').mockImplementation(file => file === path.join(source.collectionRoot, note.path)
        ? Promise.reject(new Error('unlink failed')) : unlink(file));
    }
    await expect(moveNoteToCollection(source, target, note.path)).rejects.toThrow(`${failure} failed`);
    expect(await fs.readFile(path.join(source.collectionRoot, note.path))).toEqual(original);
    await expect(fs.access(path.join(target.settings.notes_directory, 'project.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(source.indexManager.titleIndex.project).toBe(note.path);
    expect(target.indexManager.titleIndex.project).toBeUndefined();
    expect(await fs.readFile(path.join(sourceAttachments, 'keep.txt'), 'utf8')).toBe('Attachment');
    await expect(fs.access(path.join(target.settings.attachments_directory, note.slug))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.access(target.revisionStore.getNoteHistoryDir(note.path))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('aborts if attachments change during the move, preserving the new source data', async () => {
    const sourceAttachments = path.join(source.settings.attachments_directory, note.slug);
    await fs.mkdir(sourceAttachments, { recursive: true });
    await fs.writeFile(path.join(sourceAttachments, 'old.txt'), 'Existing attachment');
    const save = source.indexManager.saveIndexes.bind(source.indexManager);
    jest.spyOn(source.indexManager, 'saveIndexes').mockImplementationOnce(async () => {
      await fs.writeFile(path.join(sourceAttachments, 'new.txt'), 'New attachment during move');
      await save();
    });
    await expect(moveNoteToCollection(source, target, note.path)).rejects.toThrow('changed while moving');
    expect(await fs.readFile(path.join(sourceAttachments, 'new.txt'), 'utf8')).toBe('New attachment during move');
    await expect(fs.access(path.join(source.collectionRoot, note.path))).resolves.toBeUndefined();
    await expect(fs.access(path.join(target.settings.notes_directory, 'project.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('rejects a stale editor snapshot, same collection, virtual note, and path traversal', async () => {
    await expect(moveNoteToCollection(source, target, note.path, { saveToken: 'stale' })).rejects.toThrow('changed on disk');
    await expect(moveNoteToCollection(source, source, note.path)).rejects.toThrow('different');
    await expect(moveNoteToCollection(source, target, '__virtual__/incomplete-tasks.md')).rejects.toThrow('regular note');
    await expect(moveNoteToCollection(source, target, '../outside.md')).rejects.toThrow('outside');
  });
});
