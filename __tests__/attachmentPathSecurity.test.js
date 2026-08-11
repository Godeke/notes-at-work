const fs = require('fs').promises;
const path = require('path');
const FileManager = require('../src/fileManager');
const NotesService = require('../src/notesService');

describe('attachment path security', () => {
  const testBase = path.join(process.cwd(), 'tmp-attachment-path-security');
  const collectionRoot = path.join(testBase, 'collection');
  const attachmentsDir = path.join(collectionRoot, 'data', 'attachments');
  let fileManager;
  let service;

  beforeEach(async () => {
    await fs.rm(testBase, { recursive: true, force: true });
    fileManager = new FileManager({
      notes_directory: path.join(collectionRoot, 'data', 'notes'),
      attachments_directory: attachmentsDir
    });
    service = new NotesService({
      collection_root: collectionRoot,
      notes_directory: path.join(collectionRoot, 'data', 'notes'),
      indexes_directory: path.join(collectionRoot, 'data', 'indexes'),
      attachments_directory: attachmentsDir,
      history_directory: path.join(collectionRoot, 'data', 'history'),
      enable_search_enrichment: false,
      enable_search_semantics: false
    });
  });

  afterEach(async () => {
    await fs.rm(testBase, { recursive: true, force: true });
  });

  test.each([
    '../escaped.txt',
    '..\\escaped.txt',
    'nested/file.txt',
    'nested\\file.txt',
    '.',
    '..',
    'bad\0name.txt',
    'CON.txt',
    'report.txt.',
    'report.txt '
  ])('FileManager rejects unsafe attachment filename %p', async (filename) => {
    await expect(
      fileManager.saveAttachment('note', Buffer.from('payload'), filename)
    ).rejects.toThrow(/attachment filename|plain filename|unsafe/i);
  });

  test('NotesService rejects traversal without writing outside the note attachment directory', async () => {
    const escapedPath = path.join(attachmentsDir, 'escaped.txt');

    await expect(
      service.saveAttachment('data/notes/note.md', '../escaped.txt', Buffer.from('payload'))
    ).rejects.toThrow(/attachment filename|plain filename|unsafe/i);

    await expect(fs.access(escapedPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('accepts a valid Unicode basename and preserves overwrite behavior', async () => {
    const filename = 'résumé 你好.txt';
    const firstPath = await fileManager.saveAttachment('note', Buffer.from('first'), filename);
    const secondPath = await fileManager.saveAttachment('note', Buffer.from('second'), filename);

    expect(secondPath).toBe(firstPath);
    await expect(fs.readFile(firstPath, 'utf8')).resolves.toBe('second');
    expect(path.dirname(firstPath)).toBe(path.join(attachmentsDir, 'note'));
  });
});
