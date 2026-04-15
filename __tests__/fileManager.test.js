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

  test('round-trips YAML-sensitive titles safely', async () => {
    const title = 'Spec: "quoted" #tag';
    const filePath = await fm.createNote(title, 'Body');

    const created = await fm.readNote(filePath);
    expect(created.metadata.title).toBe(title);

    await fm.updateNoteMetadata(filePath, { ...created.metadata, title }, created.content);
    const updated = await fm.readNote(filePath);
    expect(updated.metadata.title).toBe(title);
    expect(updated.content).toBe(created.content);
  });

  test('falls back when replacing an existing note via rename fails', async () => {
    const filePath = await fm.createNote('Rename Fallback', 'Before');
    const renameSpy = jest.spyOn(fs, 'rename').mockImplementationOnce(async () => {
      const error = new Error('operation not permitted');
      error.code = 'EPERM';
      throw error;
    });

    try {
      await fm.updateNote(filePath, 'After');
      const updated = await fm.readNote(filePath);
      expect(updated.content).toBe('After');

      const entries = await fs.readdir(path.dirname(filePath));
      expect(entries.some(name => name.startsWith('.tmp-'))).toBe(false);
    } finally {
      renameSpy.mockRestore();
    }
  });
});

describe('FileManager.deleteAttachments()', () => {
  const base = path.join(process.cwd(), 'tmp-attachments-test');
  const notesDir = path.join(base, 'notes');
  const attachmentsDir = path.join(base, 'attachments');
  let fm;

  beforeAll(async () => {
    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(attachmentsDir, { recursive: true });
    fm = new FileManager({ 
      notes_directory: notesDir,
      attachments_directory: attachmentsDir
    });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  test('deletes attachment directory with files', async () => {
    const noteSlug = 'test-note-with-attachments';
    const attachmentDir = path.join(attachmentsDir, noteSlug);
    
    // Create attachment directory with files
    await fs.mkdir(attachmentDir, { recursive: true });
    await fs.writeFile(path.join(attachmentDir, 'file1.txt'), 'content1');
    await fs.writeFile(path.join(attachmentDir, 'file2.txt'), 'content2');
    
    // Verify directory exists
    await expect(fs.access(attachmentDir)).resolves.toBeUndefined();
    
    // Delete attachments
    const result = await fm.deleteAttachments(noteSlug);
    
    // Verify success
    expect(result.ok).toBe(true);
    expect(result.error).toBeUndefined();
    
    // Verify directory no longer exists
    await expect(fs.access(attachmentDir)).rejects.toThrow();
  });

  test('handles non-existent attachment directory gracefully', async () => {
    const noteSlug = 'note-without-attachments';
    
    // Verify directory doesn't exist
    const attachmentDir = path.join(attachmentsDir, noteSlug);
    await expect(fs.access(attachmentDir)).rejects.toThrow();
    
    // Delete attachments (should succeed even though directory doesn't exist)
    const result = await fm.deleteAttachments(noteSlug);
    
    // Verify success
    expect(result.ok).toBe(true);
    expect(result.error).toBeUndefined();
  });

  test('deletes empty attachment directory', async () => {
    const noteSlug = 'note-with-empty-attachments';
    const attachmentDir = path.join(attachmentsDir, noteSlug);
    
    // Create empty attachment directory
    await fs.mkdir(attachmentDir, { recursive: true });
    
    // Verify directory exists
    await expect(fs.access(attachmentDir)).resolves.toBeUndefined();
    
    // Delete attachments
    const result = await fm.deleteAttachments(noteSlug);
    
    // Verify success
    expect(result.ok).toBe(true);
    expect(result.error).toBeUndefined();
    
    // Verify directory no longer exists
    await expect(fs.access(attachmentDir)).rejects.toThrow();
  });

  test('deletes nested directory structure', async () => {
    const noteSlug = 'note-with-nested-attachments';
    const attachmentDir = path.join(attachmentsDir, noteSlug);
    
    // Create nested directory structure
    await fs.mkdir(path.join(attachmentDir, 'subdir1', 'subdir2'), { recursive: true });
    await fs.writeFile(path.join(attachmentDir, 'file1.txt'), 'content1');
    await fs.writeFile(path.join(attachmentDir, 'subdir1', 'file2.txt'), 'content2');
    await fs.writeFile(path.join(attachmentDir, 'subdir1', 'subdir2', 'file3.txt'), 'content3');
    
    // Verify directory exists
    await expect(fs.access(attachmentDir)).resolves.toBeUndefined();
    
    // Delete attachments
    const result = await fm.deleteAttachments(noteSlug);
    
    // Verify success
    expect(result.ok).toBe(true);
    expect(result.error).toBeUndefined();
    
    // Verify directory no longer exists
    await expect(fs.access(attachmentDir)).rejects.toThrow();
  });
});
