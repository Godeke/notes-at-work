const FileManager = require('../src/fileManager');
const path = require('path');
const fs = require('fs').promises;

describe('Minimal edit/save loop', () => {
  const base = path.join(process.cwd(), 'tmp-notes');
  const notesDir = path.join(base, 'notes');
  let fm;

  beforeAll(async () => {
    await fs.mkdir(notesDir, { recursive: true });
    fm = new FileManager({ notes_directory: notesDir });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  test('create and update note', async () => {
    const title = 'Test Note';
    const content = 'Initial content.';
    const filePath = await fm.createNote(title, content);
    let note = await fm.readNote(filePath);
    expect(note.content).toContain('Initial content.');

    // Update
    const updated = 'Updated content.';
    await fm.updateNote(filePath, updated);
    note = await fm.readNote(filePath);
    expect(note.content).toContain('Updated content.');
  });
});
