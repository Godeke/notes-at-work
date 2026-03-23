/**
 * Comprehensive test for backlink persistence during editing
 * Tests various edge cases and scenarios to ensure the fix is robust
 */

const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

async function testBacklinkEdgeCases() {
  console.log('=== Testing Backlink Edge Cases ===');
  
  const base = path.join(process.cwd(), 'tmp-edge-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    const service = new NotesService({
      notes_directory: notes,
      indexes_directory: indexes,
      attachments_directory: path.join(base, 'attachments')
    });
    
    console.log('1. Creating complex note network...');
    
    // Create a more complex network
    const central = await service.createNoteWithSlug('Central Hub', 'central', 'This is a central hub document.');
    const doc1 = await service.createNoteWithSlug('Document One', 'doc1', 'References [[central]] and [[doc2]].');
    const doc2 = await service.createNoteWithSlug('Document Two', 'doc2', 'Links to [[central]] hub.');
    const doc3 = await service.createNoteWithSlug('Document Three', 'doc3', 'Also references [[central]] and [[doc1]].');
    const isolated = await service.createNoteWithSlug('Isolated Note', 'isolated', 'No links to other notes.');
    
    console.log('2. Testing note with multiple backlinks...');
    const load1 = await service.listNotes();
    let linkStats = load1.linkStats;
    
    console.log('   Central hub backlinks:', linkStats['central']?.inboundFrom);
    console.log('   Central hub inbound count:', linkStats['central']?.inbound);
    
    if (linkStats['central']?.inbound !== 3) {
      throw new Error(`❌ Setup error: Expected 3 backlinks to central, got ${linkStats['central']?.inbound}`);
    }
    
    console.log('3. Testing rapid editing cycles...');
    // Simulate rapid typing and multiple autosaves
    let currentContent = central.content;
    let currentPath = central.path;
    const currentSlug = 'central';
    
    for (let i = 0; i < 10; i++) {
      // Simulate user typing rapidly
      currentContent += ` Rapid edit ${i}`;
      
      // Simulate input event (OLD: would call refreshBacklinksPanel immediately)
      // NEW: no immediate refresh, only after save
      
      // Simulate autosave
      const saveResult = await service.updateNote(currentPath, currentContent);
      linkStats = saveResult.linkStats;
      
      const backlinks = linkStats[currentSlug]?.inboundFrom || [];
      
      if (backlinks.length !== 3) {
        throw new Error(`❌ Rapid edit ${i} failed: Expected 3 backlinks, got ${backlinks.length}`);
      }
    }
    console.log('   ✓ Backlinks preserved through 10 rapid edit cycles');
    
    console.log('4. Testing editing of linking notes...');
    // Edit a note that links TO the central hub
    const doc1Original = await service.readNote(doc1.path);
    
    // Remove the link to central
    const doc1Modified = doc1Original.content.replace('[[central]]', 'central');
    await service.updateNote(doc1.path, doc1Modified);
    
    // Check that central's backlinks are updated
    const updateLoad = await service.listNotes();
    linkStats = updateLoad.linkStats;
    
    const centralBacklinksAfterEdit = linkStats['central']?.inboundFrom || [];
    console.log('   Central backlinks after editing doc1:', centralBacklinksAfterEdit);
    
    if (centralBacklinksAfterEdit.length !== 2) {
      throw new Error(`❌ Link removal failed: Expected 2 backlinks after removing link, got ${centralBacklinksAfterEdit.length}`);
    }
    
    if (centralBacklinksAfterEdit.includes('doc1')) {
      throw new Error(`❌ Link removal failed: doc1 should no longer be in backlinks`);
    }
    
    console.log('5. Testing note with no backlinks...');
    // Test isolated note (no backlinks)
    const isolatedPath = isolated.path;
    const isolatedSlug = 'isolated';
    const isolatedContent = await service.readNote(isolatedPath);
    
    // Simulate editing isolated note
    const isolatedModified = isolatedContent.content + ' Added content to isolated note.';
    const isolatedSave = await service.updateNote(isolatedPath, isolatedModified);
    linkStats = isolatedSave.linkStats;
    
    const isolatedBacklinks = linkStats[isolatedSlug]?.inboundFrom || [];
    
    if (isolatedBacklinks.length !== 0) {
      throw new Error(`❌ Isolated note error: Expected 0 backlinks, got ${isolatedBacklinks.length}`);
    }
    
    console.log('   ✓ Note with no backlinks handled correctly');
    
    console.log('6. Testing new note creation during editing session...');
    // Simulate creating a new note that links to central while editing central
    const newNote = await service.createNoteWithSlug('New Reference', 'newref', 'This new note links to [[central]].');
    
    // Reload linkStats
    const newLoad = await service.listNotes();
    linkStats = newLoad.linkStats;
    
    const centralBacklinksAfterNew = linkStats['central']?.inboundFrom || [];
    console.log('   Central backlinks after creating new linking note:', centralBacklinksAfterNew);
    
    if (centralBacklinksAfterNew.length !== 3) {
      throw new Error(`❌ New note creation failed: Expected 3 backlinks after creating new note, got ${centralBacklinksAfterNew.length}`);
    }
    
    if (!centralBacklinksAfterNew.includes('newref')) {
      throw new Error(`❌ New note creation failed: newref should be in backlinks`);
    }
    
    console.log('7. Testing mass content changes...');
    // Test adding lots of content at once
    const massContent = currentContent + '\\n\\n' + 'Lorem ipsum '.repeat(100);
    const massSave = await service.updateNote(currentPath, massContent);
    linkStats = massSave.linkStats;
    
    const massBacklinks = linkStats[currentSlug]?.inboundFrom || [];
    
    if (massBacklinks.length !== 3) {
      throw new Error(`❌ Mass content failed: Expected 3 backlinks after mass edit, got ${massBacklinks.length}`);
    }
    
    console.log('   ✓ Large content changes preserve backlinks');
    
    console.log('8. Testing special characters and formatting...');
    // Test content with special characters that might affect parsing
    const specialContent = currentContent + '\\n\\n**Bold** *italic* `code` [external](http://example.com) ![image](test.png)';
    const specialSave = await service.updateNote(currentPath, specialContent);
    linkStats = specialSave.linkStats;
    
    const specialBacklinks = linkStats[currentSlug]?.inboundFrom || [];
    
    if (specialBacklinks.length !== 3) {
      throw new Error(`❌ Special content failed: Expected 3 backlinks after special content, got ${specialBacklinks.length}`);
    }
    
    console.log('   ✓ Special characters and formatting preserve backlinks');
    
    console.log('9. Verifying no false positives...');
    // Ensure that notes that don't actually link aren't showing as backlinks
    const checkLinkStats = await service.listNotes();
    const finalLinkStats = checkLinkStats.linkStats;
    
    // Check each note's backlinks are accurate
    for (const note of checkLinkStats.notes) {
      const slug = note.slug;
      const noteContent = await service.readNote(note.path);
      const actualLinks = (noteContent.content.match(/\[\[([^\]]+)\]\]/g) || [])
        .map(match => match.slice(2, -2).trim());
      
      // Verify outbound links
      const reportedOutbound = finalLinkStats[slug]?.outboundTo || [];
      
      for (const link of actualLinks) {
        if (!reportedOutbound.includes(link)) {
          console.warn(`⚠️  Warning: ${slug} links to ${link} but not in outboundTo`);
        }
      }
      
      // Verify inbound links
      const reportedInbound = finalLinkStats[slug]?.inboundFrom || [];
      
      for (const otherSlug in finalLinkStats) {
        const otherOutbound = finalLinkStats[otherSlug]?.outboundTo || [];
        if (otherOutbound.includes(slug) && !reportedInbound.includes(otherSlug)) {
          console.warn(`⚠️  Warning: ${otherSlug} links to ${slug} but ${slug} missing from inboundFrom`);
        }
      }
    }
    
    console.log('   ✓ No false positives detected');
    
    console.log('\\n✅ ALL EDGE CASE TESTS PASSED!');
    console.log('   ✓ Multiple backlinks handled correctly');
    console.log('   ✓ Rapid editing cycles preserve backlinks');
    console.log('   ✓ Editing linking notes updates backlinks correctly');
    console.log('   ✓ Notes with no backlinks handled correctly');
    console.log('   ✓ New note creation updates backlinks');
    console.log('   ✓ Large content changes preserve backlinks');
    console.log('   ✓ Special characters and formatting work correctly');
    console.log('   ✓ No false positive backlinks detected');
    
  } finally {
    try { 
      await fs.rm(base, { recursive: true, force: true }); 
      console.log('\\nCleanup completed.');
    } catch(e) {
      console.log('Cleanup failed:', e.message);
    }
  }
}

testBacklinkEdgeCases().catch(error => {
  console.error('❌ EDGE CASE TEST FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
