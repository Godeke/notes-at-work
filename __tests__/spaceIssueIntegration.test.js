const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

describe('Space Issue Integration Test', () => {
  const testBase = path.join(process.cwd(), 'tmp-space-test');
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

  test('adding a space to note content preserves backlinks', async () => {
    // Create test files - note-a has content, note-b links to note-a
    const noteA = await service.createNoteWithSlug('Note A', 'note-a', 'Original content of note A');
    const noteB = await service.createNoteWithSlug('Note B', 'note-b', 'This links to [[note-a]]');
    
    console.log('=== INITIAL STATE ===');
    let linkStats = service.getLinkStats();
    console.log('Link stats for note-a:', linkStats['note-a']);
    expect(linkStats['note-a'].inbound).toBe(1);
    expect(linkStats['note-a'].inboundFrom).toContain('note-b');
    
    // Simulate what happens when user adds a space to note-a
    const originalContent = 'Original content of note A';
    const newContentWithSpace = 'Original content of note A '; // Added a space at the end
    
    console.log('\n=== ADDING A SPACE TO NOTE-A ===');
    console.log('Original content:', JSON.stringify(originalContent));
    console.log('New content:     ', JSON.stringify(newContentWithSpace));
    
    // This simulates what happens during save
    await service.updateNote(noteA.path, newContentWithSpace);
    
    console.log('\n=== AFTER UPDATE ===');
    linkStats = service.getLinkStats();
    console.log('Link stats for note-a:', linkStats['note-a']);
    
    // The key test: backlinks should still be preserved
    expect(linkStats['note-a'].inbound).toBe(1);
    expect(linkStats['note-a'].inboundFrom).toContain('note-b');
    
    // Verify the content was actually updated (note: trailing spaces are preserved)
    const updatedNote = await service.readNote(noteA.path);
    expect(updatedNote.content.trim()).toBe(newContentWithSpace.trim());
    
    console.log('\n=== TEST PASSED ===');
    console.log('Backlinks preserved after adding space to note content');
  });

  test('multiple small edits preserve backlinks consistently', async () => {
    // Create a network of linked notes
    const noteA = await service.createNoteWithSlug('Central Note', 'central', 'This is the central note.');
    const noteB = await service.createNoteWithSlug('First Linker', 'linker-1', 'This links to [[central]] for reference.');
    const noteC = await service.createNoteWithSlug('Second Linker', 'linker-2', 'Also linking to [[central]] here.');
    const noteD = await service.createNoteWithSlug('Third Linker', 'linker-3', 'Another link to [[central]] and some content.');
    
    // Verify initial state
    let linkStats = service.getLinkStats();
    expect(linkStats['central'].inbound).toBe(3);
    expect(linkStats['central'].inboundFrom).toEqual(['linker-1', 'linker-2', 'linker-3']);
    
    // Perform multiple small edits to the central note
    const edits = [
      'This is the central note.',
      'This is the central note. ',  // add space
      'This is the central note.\n',  // add newline
      'This is the central note.\n\nNew paragraph.',  // add content
      'This is the central note.\n\nNew paragraph. ',  // add space again
      'This is the central note.\n\nNew paragraph.\n\nAnother addition.',  // more content
    ];
    
    for (let i = 1; i < edits.length; i++) {
      console.log(`\n=== EDIT ${i}: ${JSON.stringify(edits[i])} ===`);
      
      await service.updateNote(noteA.path, edits[i]);
      
      linkStats = service.getLinkStats();
      console.log(`After edit ${i}, central inbound count:`, linkStats['central'].inbound);
      
      // Backlinks should remain consistent
      expect(linkStats['central'].inbound).toBe(3);
      expect(linkStats['central'].inboundFrom).toEqual(['linker-1', 'linker-2', 'linker-3']);
      
      // Content should be updated (check trimmed version since file may normalize whitespace)
      const updatedNote = await service.readNote(noteA.path);
      expect(updatedNote.content.trim()).toBe(edits[i].trim());
    }
  });

  test('concurrent note updates maintain link graph integrity', async () => {
    // Create notes
    const noteA = await service.createNoteWithSlug('Target', 'target', 'Target content.');
    const noteB = await service.createNoteWithSlug('Source 1', 'source-1', 'Links to [[target]] from source 1.');
    const noteC = await service.createNoteWithSlug('Source 2', 'source-2', 'Links to [[target]] from source 2.');
    
    // Verify initial state
    let linkStats = service.getLinkStats();
    expect(linkStats['target'].inbound).toBe(2);
    
    // Perform updates that could potentially interfere with each other
    // Do them sequentially to avoid race conditions in test
    await service.updateNote(noteA.path, 'Target content updated.');
    await service.updateNote(noteB.path, 'Links to [[target]] from source 1. Updated.');
    await service.updateNote(noteC.path, 'Links to [[target]] from source 2. Also updated.');
    
    // Verify final state
    linkStats = service.getLinkStats();
    expect(linkStats['target'].inbound).toBe(2);
    expect(linkStats['target'].inboundFrom).toContain('source-1');
    expect(linkStats['target'].inboundFrom).toContain('source-2');
  });

  test('edge case: empty content and whitespace-only content', async () => {
    const noteA = await service.createNoteWithSlug('Target', 'target', 'Target content.');
    const noteB = await service.createNoteWithSlug('Linker', 'linker', 'Links to [[target]].');
    
    let linkStats = service.getLinkStats();
    expect(linkStats['target'].inbound).toBe(1);
    
    // Update with empty content
    await service.updateNote(noteA.path, '');
    linkStats = service.getLinkStats();
    expect(linkStats['target'].inbound).toBe(1); // Should still have inbound link
    
    // Update with whitespace-only content
    await service.updateNote(noteA.path, '   \n\t  \n  ');
    linkStats = service.getLinkStats();
    expect(linkStats['target'].inbound).toBe(1); // Should still have inbound link
    
    // Update linking note to remove link
    await service.updateNote(noteB.path, 'No longer links.');
    linkStats = service.getLinkStats();
    expect(linkStats['target'].inbound).toBe(0); // Now should have no inbound links
  });
});
