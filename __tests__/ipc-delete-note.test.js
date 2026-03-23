const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

/**
 * IPC Delete Note Handler Test
 * 
 * This test verifies that the delete-note IPC handler works correctly.
 * Since we can't easily test the actual IPC layer in unit tests, we test
 * the underlying NotesService.deleteNote() method which the IPC handler calls.
 * 
 * The IPC handler in main.js is a thin wrapper:
 *   ipcMain.handle('delete-note', async (e, relPath) => {
 *     return await notesService.deleteNote(relPath);
 *   });
 * 
 * This test validates that the service method works correctly, which ensures
 * the IPC handler will work when called from the renderer process.
 */
describe('IPC Delete Note Handler', () => {
  const testBase = path.join(process.cwd(), 'tmp-ipc-delete-test');
  const notesDir = path.join(testBase, 'notes');
  const indexesDir = path.join(testBase, 'indexes');
  const attachmentsDir = path.join(testBase, 'attachments');
  
  let service;

  beforeEach(async () => {
    // Clean up and create fresh test directories
    try { await fs.rm(testBase, { recursive: true, force: true }); } catch(e) {}
    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    await fs.mkdir(attachmentsDir, { recursive: true });
    
    service = new NotesService({
      notes_directory: notesDir,
      indexes_directory: indexesDir,
      attachments_directory: attachmentsDir
    });
    
    await service.initialize();
  });

  afterEach(async () => {
    try { await fs.rm(testBase, { recursive: true, force: true }); } catch(e) {}
  });

  test('IPC handler successfully deletes a note', async () => {
    // Create a test note
    const createResult = await service.createNote('Test Note', 'Test content');
    expect(createResult.slug).toBe('test-note');
    
    // Verify note exists
    const notesBefore = await service.listNotes();
    expect(notesBefore.notes).toHaveLength(2);
    expect(notesBefore.notes[0].slug).toBe('__incomplete-tasks__');
    expect(notesBefore.notes[1].slug).toBe('test-note');
    
    // Delete the note (simulating IPC call)
    const deleteResult = await service.deleteNote(createResult.path);
    
    // Verify deletion was successful
    expect(deleteResult.ok).toBe(true);
    expect(deleteResult.linkStats).toBeDefined();
    expect(deleteResult.linkStats['test-note']).toBeUndefined();
    
    // Verify note no longer exists in list
    const notesAfter = await service.listNotes();
    expect(notesAfter.notes).toHaveLength(1);
    expect(notesAfter.notes[0].slug).toBe('__incomplete-tasks__');
    
    // Verify file was deleted
    const noteFilePath = path.join(notesDir, 'test-note.md');
    await expect(fs.access(noteFilePath)).rejects.toThrow();
  });

  test('IPC handler returns error for non-existent note', async () => {
    // Try to delete a note that doesn't exist
    const deleteResult = await service.deleteNote('data/notes/non-existent.md');
    
    // Should return error
    expect(deleteResult.ok).toBe(false);
    expect(deleteResult.error).toBeDefined();
  });

  test('IPC handler updates link statistics after deletion', async () => {
    // Create two notes with a link
    const note1 = await service.createNote('Note One', '[[note-two]]');
    const note2 = await service.createNote('Note Two', 'Content');
    
    // Verify link statistics before deletion
    const statsBefore = service.getLinkStats();
    expect(statsBefore['note-one'].outbound).toBe(1);
    expect(statsBefore['note-two'].inbound).toBe(1);
    
    // Delete note-two (simulating IPC call)
    const deleteResult = await service.deleteNote(note2.path);
    
    // Verify deletion was successful
    expect(deleteResult.ok).toBe(true);
    
    // Verify link statistics were updated
    expect(deleteResult.linkStats['note-two']).toBeUndefined();
    expect(deleteResult.linkStats['note-one'].outbound).toBe(0);
    expect(deleteResult.linkStats['note-one'].outboundTo).toEqual([]);
  });

  test('IPC handler deletes attachments with note', async () => {
    // Create a note
    const note = await service.createNote('Note With Attachment', 'Content');
    
    // Add an attachment
    const attachmentBuffer = Buffer.from('test attachment data');
    await service.saveAttachment(note.path, 'test.txt', attachmentBuffer);
    
    // Verify attachment exists
    const attachmentDir = path.join(attachmentsDir, note.slug);
    const attachmentFile = path.join(attachmentDir, 'test.txt');
    await expect(fs.access(attachmentFile)).resolves.not.toThrow();
    
    // Delete the note (simulating IPC call)
    const deleteResult = await service.deleteNote(note.path);
    
    // Verify deletion was successful
    expect(deleteResult.ok).toBe(true);
    
    // Verify attachment directory was deleted
    await expect(fs.access(attachmentDir)).rejects.toThrow();
  });
});
