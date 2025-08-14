const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

describe('NotesService Integration Tests', () => {
  const testBase = path.join(process.cwd(), 'tmp-service-test');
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

  describe('Note Creation', () => {
    test('creates note with auto-generated slug', async () => {
      const result = await service.createNote('My Test Note', 'This is test content.');
      
      expect(result.slug).toBe('my-test-note');
      expect(result.path).toMatch(/my-test-note\.md$/);
      expect(result.linkStats).toBeDefined();
      
      // Verify file was created
      const noteContent = await service.readNote(result.path);
      expect(noteContent.content).toContain('This is test content.');
      expect(noteContent.metadata.title).toBe('My Test Note');
    });

    test('creates note with specific slug', async () => {
      const result = await service.createNoteWithSlug('Custom Title', 'custom-slug', 'Custom content.');
      
      expect(result.slug).toBe('custom-slug');
      expect(result.path).toMatch(/custom-slug\.md$/);
      
      // Verify indexes were updated
      const state = service._getInternalState();
      expect(state.titleIndex['custom-slug']).toBeDefined();
      expect(state.contentIndex['custom']).toContain(result.path);
    });

    test('handles duplicate titles with unique slugs', async () => {
      await service.createNote('Same Title', 'Content 1');
      const result2 = await service.createNote('Same Title', 'Content 2');
      
      expect(result2.slug).not.toBe('same-title');
      expect(result2.slug).toMatch(/same-title-\d+/);
    });
  });

  describe('Note Updates', () => {
    test('updates note content and indexes', async () => {
      const created = await service.createNote('Update Test', 'Original content');
      
      const updated = await service.updateNote(created.path, 'Updated content with new keywords');
      
      expect(updated.ok).toBe(true);
      
      // Verify content was updated
      const note = await service.readNote(created.path);
      expect(note.content).toContain('Updated content with new keywords');
      
      // Verify indexes were updated
      const state = service._getInternalState();
      expect(state.contentIndex['keywords']).toContain(created.path);
      expect(state.contentIndex['original']).toBeUndefined(); // Key should not exist since no files contain 'original' anymore
    });

    test('preserves metadata during updates', async () => {
      const created = await service.createNote('Metadata Test', 'Original');
      
      // Read the original to verify metadata
      const original = await service.readNote(created.path);
      expect(original.metadata.title).toBe('Metadata Test');
      expect(original.metadata.created_at).toBeDefined();
      
      await service.updateNote(created.path, 'Updated content');
      
      const updated = await service.readNote(created.path);
      expect(updated.metadata.title).toBe('Metadata Test');
      expect(updated.metadata.created_at).toBeDefined();
      expect(updated.metadata.updated_at).not.toBe(original.metadata.updated_at);
      expect(new Date(updated.metadata.updated_at) > new Date(original.metadata.updated_at)).toBe(true);
    });
  });

  describe('Note Deletion', () => {
    test('deletes note and updates indexes', async () => {
      const created = await service.createNote('Delete Test', 'Content to delete');
      
      // Verify note exists
      expect(await service.readNote(created.path)).toBeDefined();
      
      const result = await service.deleteNote(created.path);
      expect(result.ok).toBe(true);
      
      // Verify file was deleted
      const fullPath = path.join(process.cwd(), created.path);
      await expect(fs.access(fullPath)).rejects.toThrow();
      
      // Verify indexes were updated
      const state = service._getInternalState();
      expect(state.titleIndex[created.slug]).toBeUndefined();
    });
  });

  describe('Link Graph Management', () => {
    test('builds link graph correctly', async () => {
      const note1 = await service.createNoteWithSlug('First Note', 'note-1', 'This is the first note.');
      const note2 = await service.createNoteWithSlug('Second Note', 'note-2', 'This links to [[note-1]] and mentions it.');
      const note3 = await service.createNoteWithSlug('Third Note', 'note-3', 'This also links to [[note-1]] for testing.');
      
      const linkStats = service.getLinkStats();
      
      // note-1 should have 2 inbound links
      expect(linkStats['note-1'].inbound).toBe(2);
      expect(linkStats['note-1'].inboundFrom).toContain('note-2');
      expect(linkStats['note-1'].inboundFrom).toContain('note-3');
      
      // note-2 should have 1 outbound link
      expect(linkStats['note-2'].outbound).toBe(1);
      expect(linkStats['note-2'].outboundTo).toContain('note-1');
      
      // note-3 should have 1 outbound link
      expect(linkStats['note-3'].outbound).toBe(1);
      expect(linkStats['note-3'].outboundTo).toContain('note-1');
    });

    test('updates link graph when note content changes', async () => {
      const note1 = await service.createNoteWithSlug('Target Note', 'target', 'Target content.');
      const note2 = await service.createNoteWithSlug('Linking Note', 'linker', 'This links to [[target]].');
      
      let linkStats = service.getLinkStats();
      expect(linkStats['target'].inbound).toBe(1);
      
      // Update note2 to remove the link
      await service.updateNote(note2.path, 'This no longer links anywhere.');
      
      linkStats = service.getLinkStats();
      expect(linkStats['target'].inbound).toBe(0);
      expect(linkStats['linker'].outbound).toBe(0);
    });

    test('maintains link graph consistency when notes are deleted', async () => {
      const note1 = await service.createNoteWithSlug('Target Note', 'target', 'Target content.');
      const note2 = await service.createNoteWithSlug('Linking Note', 'linker', 'This links to [[target]].');
      
      let linkStats = service.getLinkStats();
      expect(linkStats['target'].inbound).toBe(1);
      expect(linkStats['linker'].outbound).toBe(1);
      
      // Delete the linking note
      await service.deleteNote(note2.path);
      
      linkStats = service.getLinkStats();
      expect(linkStats['target'].inbound).toBe(0);
      expect(linkStats['linker']).toBeUndefined();
    });
  });

  describe('Search Functionality', () => {
    beforeEach(async () => {
      await service.createNoteWithSlug('Project Alpha', 'project-alpha', 'This is about the alpha project with deadlines.');
      await service.createNoteWithSlug('Meeting Notes', 'meeting-notes', 'Sprint planning for the project discussed deadlines.');
      await service.createNoteWithSlug('Random Thoughts', 'random', 'Some thoughts about life and happiness.');
    });

    test('searches by title', async () => {
      const results = await service.search('project');
      
      expect(results.titleMatches).toContain('tmp-service-test/notes/project-alpha.md');
      expect(results.contentMatches).toContain('tmp-service-test/notes/meeting-notes.md');
    });

    test('searches by content', async () => {
      const results = await service.search('deadlines');
      
      // Both notes contain "deadlines"
      expect(results.contentMatches.length).toBeGreaterThanOrEqual(2);
      expect(results.contentMatches).toContain('tmp-service-test/notes/project-alpha.md');
      expect(results.contentMatches).toContain('tmp-service-test/notes/meeting-notes.md');
    });

    test('returns empty results for non-existent terms', async () => {
      const results = await service.search('nonexistent');
      
      expect(results.titleMatches).toHaveLength(0);
      expect(results.contentMatches).toHaveLength(0);
    });
  });

  describe('Attachment Management', () => {
    test('saves and lists attachments', async () => {
      const note = await service.createNote('Attachment Test', 'Content with attachments.');
      
      // Create a simple test file buffer
      const testContent = 'This is a test file content';
      const buffer = Buffer.from(testContent, 'utf8');
      
      const attachment = await service.saveAttachment(note.path, 'test.txt', buffer);
      
      expect(attachment.path).toMatch(/test\.txt$/);
      expect(attachment.fileUrl).toMatch(/file:\/\/\//);
      
      // List attachments
      const attachments = await service.listAttachments(note.path);
      expect(attachments).toHaveLength(1);
      expect(attachments[0].name).toBe('test.txt');
    });

    test('rejects oversized attachments', async () => {
      const note = await service.createNote('Size Test', 'Content.');
      
      // Create a buffer larger than 5MB
      const largeBuffer = Buffer.alloc(6 * 1024 * 1024, 'a');
      
      await expect(service.saveAttachment(note.path, 'large.txt', largeBuffer))
        .rejects.toThrow('File too large');
    });
  });

  describe('External File Change Handling', () => {
    test('handles external file additions', async () => {
      // Manually create a file
      const filePath = path.join(notesDir, 'external.md');
      await fs.writeFile(filePath, '---\ntitle: External Note\n---\nExternally created content.');
      
      const result = await service.handleExternalFileChange(filePath, 'add');
      
      expect(result.updated).toBe(true);
      expect(result.linkStats).toBeDefined();
      
      // Verify it's in the index
      const state = service._getInternalState();
      expect(state.titleIndex['external']).toBeDefined();
    });

    test('handles external file deletions', async () => {
      const note = await service.createNote('Will Be Deleted', 'Content.');
      const fullPath = path.join(process.cwd(), note.path);
      
      // Verify it exists in index
      let state = service._getInternalState();
      expect(state.titleIndex[note.slug]).toBeDefined();
      
      const result = await service.handleExternalFileChange(fullPath, 'unlink');
      
      expect(result.removed).toBe(true);
      
      // Verify it's removed from index
      state = service._getInternalState();
      expect(state.titleIndex[note.slug]).toBeUndefined();
    });
  });

  describe('Index Rebuilding', () => {
    test('rebuilds indexes from existing files', async () => {
      // Create some notes
      await service.createNote('Rebuild Test 1', 'Content one with keywords.');
      await service.createNote('Rebuild Test 2', 'Content two with different keywords.');
      
      // Clear indexes manually
      service._getInternalState().titleIndex = {};
      service._getInternalState().contentIndex = {};
      service._getInternalState().linkGraph = { outbound: {}, inbound: {} };
      
      // Rebuild
      await service.rebuildIndexes();
      
      const state = service._getInternalState();
      expect(Object.keys(state.titleIndex)).toHaveLength(2);
      expect(state.contentIndex['keywords']).toHaveLength(2);
    });
  });

  describe('Data Consistency', () => {
    test('maintains consistency between file operations and indexes', async () => {
      const note1 = await service.createNoteWithSlug('Source', 'source', 'Source content.');
      const note2 = await service.createNoteWithSlug('Linker', 'linker', 'Links to [[source]] here.');
      
      // Verify initial state
      let linkStats = service.getLinkStats();
      expect(linkStats['source'].inbound).toBe(1);
      
      // Update the linking note
      await service.updateNote(note2.path, 'Links to [[source]] and adds more content.');
      
      // Should still have the link
      linkStats = service.getLinkStats();
      expect(linkStats['source'].inbound).toBe(1);
      
      // Remove the link
      await service.updateNote(note2.path, 'No longer links anywhere.');
      
      // Should have no links
      linkStats = service.getLinkStats();
      expect(linkStats['source'].inbound).toBe(0);
    });
  });
});
