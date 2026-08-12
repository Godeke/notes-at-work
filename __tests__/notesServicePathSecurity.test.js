const fs = require('fs').promises;
const path = require('path');
const NotesService = require('../src/notesService');

describe('NotesService collection path security', () => {
  const testBase = path.join(process.cwd(), 'tmp-notes-service-path-security');
  const collectionRoot = path.join(testBase, 'collection');
  const notesDir = path.join(collectionRoot, 'data', 'notes');
  const outsideDir = path.join(testBase, 'collection-sibling');
  const outsideNote = path.join(outsideDir, 'outside.md');
  let service;

  beforeEach(async () => {
    await fs.rm(testBase, { recursive: true, force: true });
    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(outsideDir, { recursive: true });
    await fs.writeFile(outsideNote, '---\ntitle: Outside\n---\nsecret', 'utf8');

    service = new NotesService({
      collection_root: collectionRoot,
      notes_directory: notesDir,
      indexes_directory: path.join(collectionRoot, 'data', 'indexes'),
      attachments_directory: path.join(collectionRoot, 'data', 'attachments'),
      history_directory: path.join(collectionRoot, 'data', 'history'),
      enable_search_enrichment: false,
      enable_search_semantics: false
    });
    await service.initialize({ deferHealthCheck: true });
  });

  afterEach(async () => {
    await fs.rm(testBase, { recursive: true, force: true });
  });

  test.each([
    ['parent traversal', '../collection-sibling/outside.md'],
    ['sibling-prefix traversal', '../collection-sibling/../collection-sibling/outside.md'],
    ['absolute path', outsideNote]
  ])('readNote rejects %s', async (_label, requestedPath) => {
    await expect(service.readNote(requestedPath)).rejects.toThrow(/collection-relative|outside.*collection/i);
  });

  test.each([
    ['updateNote', (requestedPath) => service.updateNote(requestedPath, 'overwritten')],
    ['deleteNote', (requestedPath) => service.deleteNote(requestedPath)],
    ['renameNote', (requestedPath) => service.renameNote(requestedPath, 'Renamed')],
    ['toggleTask', (requestedPath) => service.toggleTask(requestedPath, 0, true)]
  ])('%s rejects traversal without modifying the target', async (_name, operation) => {
    const requestedPath = '../collection-sibling/outside.md';
    const before = await fs.readFile(outsideNote, 'utf8');

    await expect(operation(requestedPath)).rejects.toThrow(/collection-relative|outside.*collection/i);

    await expect(fs.readFile(outsideNote, 'utf8')).resolves.toBe(before);
  });

  test('supports valid nested Markdown paths inside the collection', async () => {
    const nestedDir = path.join(notesDir, 'projects');
    const nestedNote = path.join(nestedDir, 'roadmap.md');
    await fs.mkdir(nestedDir, { recursive: true });
    await fs.writeFile(nestedNote, '---\ntitle: Roadmap\n---\nInitial', 'utf8');

    const relPath = 'data/notes/projects/roadmap.md';
    await expect(service.readNote(relPath)).resolves.toMatchObject({ content: 'Initial' });
    await expect(service.updateNote(relPath, 'Updated')).resolves.toMatchObject({ ok: true });
    await expect(service.readNote(relPath)).resolves.toMatchObject({ content: 'Updated' });
  });
});
