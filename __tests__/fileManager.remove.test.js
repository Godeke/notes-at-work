const FileManager = require('../src/fileManager');
const path = require('path');
const fs = require('fs').promises;

describe('Create and remove note', () => {
  const base = path.join(process.cwd(), 'tmp-notes-remove');
  const notesDir = path.join(base, 'notes');
  let fm;

  beforeAll(async () => {
    await fs.mkdir(notesDir, { recursive: true });
    fm = new FileManager({ notes_directory: notesDir });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  test('create and delete note file', async () => {
    const title = 'Delete Me';
    const content = 'This will be deleted.';
    const filePath = await fm.createNote(title, content);
    // Verify file exists
    const exists = await fs.stat(filePath).then(() => true, () => false);
    expect(exists).toBe(true);

    // Delete
    await fm.deleteNote(filePath);
    // Verify file is gone
    const gone = await fs.stat(filePath).then(() => false, () => true);
    expect(gone).toBe(true);
  });
});
