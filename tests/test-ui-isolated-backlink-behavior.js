const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

/**
 * Test that emulates the exact UI behavior for backlinks when user adds a space and saves.
 * This test isolates the behavior from the UI flow to verify backlinks remain consistent.
 */
async function testUIIsolatedBacklinkBehavior() {
  console.log('=== Testing UI Isolated Backlink Behavior ===');
  
  // Create temporary test directories
  const base = path.join(process.cwd(), 'tmp-ui-isolated-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    // Create test service (like main process initialization)
    const service = new NotesService({
      notes_directory: notes,
      indexes_directory: indexes,
      attachments_directory: path.join(base, 'attachments')
    });
    
    console.log('1. Setting up note network with backlinks...');
    // Create a target note that will receive backlinks
    const targetNote = await service.createNoteWithSlug('Target Document', 'target', 'This is the target document content.');
    
    // Create notes that link to the target
    const linkingNote1 = await service.createNoteWithSlug('First Reference', 'first-ref', 'This document references [[target]] for important info.');
    const linkingNote2 = await service.createNoteWithSlug('Second Reference', 'second-ref', 'Here we also link to [[target]] document.');
    const linkingNote3 = await service.createNoteWithSlug('Third Reference', 'third-ref', 'Another link to [[target]] appears here.');
    
    console.log('2. Simulating UI startup: Loading notes (like loadNotes() in renderer)...');
    // This simulates the initial loadNotes() call when the UI starts
    const initialLoad = await service.listNotes();
    let linkStats = initialLoad.linkStats;
    
    // Create slugToPath mapping (like UI does)
    const slugToPath = Object.fromEntries(initialLoad.notes.map(n => [n.slug, n.path]));
    
    console.log('   Initial linkStats for target:', linkStats['target']);
    console.log('   Initial inbound count:', linkStats['target']?.inbound);
    console.log('   Initial inbound from:', linkStats['target']?.inboundFrom);
    
    // Verify initial state
    if (linkStats['target']?.inbound !== 3) {
      throw new Error(`❌ SETUP ERROR: Expected 3 inbound links, got ${linkStats['target']?.inbound}`);
    }
    const initialBacklinks = [...(linkStats['target']?.inboundFrom || [])].sort();
    
    console.log('3. Simulating user navigation: Opening target note (like openNote() in renderer)...');
    // This simulates clicking on the target note in the UI
    const currentPath = targetNote.path;
    const noteContent = await service.readNote(currentPath);
    console.log('   Opened note title:', noteContent.metadata.title);
    console.log('   Note content length:', noteContent.content.length);
    
    console.log('4. Simulating backlinks panel display (like refreshBacklinksPanel() in renderer)...');
    // This simulates what refreshBacklinksPanel() does
    const currentSlug = currentPath.split('/').pop().replace(/\.md$/, '');
    const displayedBacklinks = (linkStats[currentSlug] && linkStats[currentSlug].inboundFrom) || [];
    console.log('   Current slug:', currentSlug);
    console.log('   Displayed backlinks:', displayedBacklinks);
    
    // Verify backlinks are displayed correctly
    if (displayedBacklinks.length !== 3) {
      throw new Error(`❌ BACKLINK DISPLAY ERROR: Expected 3 backlinks displayed, got ${displayedBacklinks.length}`);
    }
    
    console.log('5. Simulating user typing: Adding a space to note content (like editor input event)...');
    // This simulates the user typing a space in the editor
    const originalContent = noteContent.content;
    const modifiedContent = originalContent + ' '; // Add a space (common when user is thinking/pausing)
    console.log('   Original content:', JSON.stringify(originalContent));
    console.log('   Modified content:', JSON.stringify(modifiedContent));
    console.log('   Content changed by:', modifiedContent.length - originalContent.length, 'characters');
    
    console.log('6. Simulating autosave: Saving note with space (like runAutosave() in renderer)...');
    // This simulates the autosave that happens after user stops typing
    const saveResult = await service.updateNote(currentPath, modifiedContent);
    
    // Update linkStats with the result (like UI does)
    if (saveResult && saveResult.linkStats) {
      linkStats = saveResult.linkStats;
    }
    
    console.log('   Save successful:', saveResult.ok);
    console.log('   Updated linkStats for target:', linkStats['target']);
    
    console.log('7. Verifying backlinks after save (critical test)...');
    const postSaveBacklinks = (linkStats[currentSlug] && linkStats[currentSlug].inboundFrom) || [];
    const postSaveInboundCount = linkStats[currentSlug]?.inbound || 0;
    
    console.log('   Post-save inbound count:', postSaveInboundCount);
    console.log('   Post-save backlinks:', postSaveBacklinks);
    
    // Critical verification: backlinks should be exactly the same
    if (postSaveInboundCount !== 3) {
      throw new Error(`❌ BACKLINK COUNT ERROR: Expected 3 inbound links after save, got ${postSaveInboundCount}`);
    }
    
    const postSaveBacklinksSorted = [...postSaveBacklinks].sort();
    if (JSON.stringify(postSaveBacklinksSorted) !== JSON.stringify(initialBacklinks)) {
      throw new Error(`❌ BACKLINK CONSISTENCY ERROR: Backlinks changed after adding space!
        Initial: [${initialBacklinks.join(', ')}]
        After save: [${postSaveBacklinksSorted.join(', ')}]`);
    }
    
    console.log('8. Simulating backlinks panel refresh (like refreshBacklinksPanel() after save)...');
    // This simulates the refreshBacklinksPanel() call that happens after autosave
    const refreshedBacklinks = (linkStats[currentSlug] && linkStats[currentSlug].inboundFrom) || [];
    console.log('   Refreshed backlinks panel shows:', refreshedBacklinks);
    
    // Verify the UI would show the correct backlinks
    if (refreshedBacklinks.length !== 3) {
      throw new Error(`❌ UI REFRESH ERROR: Backlinks panel would show ${refreshedBacklinks.length} links instead of 3`);
    }
    
    console.log('9. Testing multiple save cycles (like multiple autosaves during editing)...');
    // Test multiple saves to ensure consistency over time
    let currentContent = modifiedContent;
    for (let i = 0; i < 5; i++) {
      // Simulate more typing: add more spaces or minor changes
      currentContent = currentContent + ` edit${i + 1}`;
      
      const cycleSaveResult = await service.updateNote(currentPath, currentContent);
      if (cycleSaveResult && cycleSaveResult.linkStats) {
        linkStats = cycleSaveResult.linkStats;
      }
      
      const cycleInboundCount = linkStats[currentSlug]?.inbound || 0;
      const cycleBacklinks = linkStats[currentSlug]?.inboundFrom || [];
      
      console.log(`   Save cycle ${i + 1}: inbound count = ${cycleInboundCount}, backlinks = [${cycleBacklinks.join(', ')}]`);
      
      if (cycleInboundCount !== 3) {
        throw new Error(`❌ SAVE CYCLE ${i + 1} ERROR: Expected 3 inbound links, got ${cycleInboundCount}`);
      }
      
      const cycleSorted = [...cycleBacklinks].sort();
      if (JSON.stringify(cycleSorted) !== JSON.stringify(initialBacklinks)) {
        throw new Error(`❌ SAVE CYCLE ${i + 1} CONSISTENCY ERROR: Backlinks changed during editing cycle!`);
      }
    }
    
    console.log('10. Testing that changes to linking notes preserve backlinks...');
    // Edit one of the notes that links TO the target
    const linkingNoteUpdate = await service.updateNote(linkingNote1.path, 'This still references [[target]] note, but with updated content and more details.');
    if (linkingNoteUpdate && linkingNoteUpdate.linkStats) {
      linkStats = linkingNoteUpdate.linkStats;
    }
    
    const finalInboundCount = linkStats[currentSlug]?.inbound || 0;
    const finalBacklinks = [...(linkStats[currentSlug]?.inboundFrom || [])].sort();
    
    console.log('   After editing linking note - inbound count:', finalInboundCount);
    console.log('   After editing linking note - backlinks:', finalBacklinks);
    
    if (finalInboundCount !== 3) {
      throw new Error(`❌ LINKING NOTE EDIT ERROR: Expected 3 inbound links after editing linking note, got ${finalInboundCount}`);
    }
    
    if (JSON.stringify(finalBacklinks) !== JSON.stringify(initialBacklinks)) {
      throw new Error(`❌ LINKING NOTE EDIT CONSISTENCY ERROR: Backlinks changed when editing linking note!`);
    }
    
    console.log('✅ UI ISOLATED BACKLINK BEHAVIOR TEST PASSED!');
    console.log('   ✓ Backlinks correctly displayed on note load');
    console.log('   ✓ Backlinks preserved when adding spaces to target note');
    console.log('   ✓ Backlinks preserved across multiple save cycles');
    console.log('   ✓ Backlinks preserved when editing linking notes');
    console.log('   ✓ UI would correctly refresh backlinks panel after all operations');
    
  } finally {
    // Clean up
    try { 
      await fs.rm(base, { recursive: true, force: true }); 
      console.log('Cleanup completed.');
    } catch(e) {
      console.log('Cleanup failed:', e.message);
    }
  }
}

// Run the test
testUIIsolatedBacklinkBehavior().catch(error => {
  console.error('❌ TEST FAILED:', error.message);
  process.exit(1);
});
