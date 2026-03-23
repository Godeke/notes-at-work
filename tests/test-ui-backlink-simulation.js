const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

async function testUIBacklinkSimulation() {
  console.log('=== Testing UI Backlink Behavior ===');
  
  // Create temporary test directories
  const base = path.join(process.cwd(), 'tmp-ui-backlink-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    // Create test service
    const service = new NotesService({
      notes_directory: notes,
      indexes_directory: indexes,
      attachments_directory: path.join(base, 'attachments')
    });
    
    console.log('1. Setting up note network similar to real application...');
    const mainNote = await service.createNoteWithSlug('My Main Note', 'main', 'This is my main note content.');
    const refANote = await service.createNoteWithSlug('Reference A', 'ref-a', 'This references [[main]] note.');
    const refBNote = await service.createNoteWithSlug('Reference B', 'ref-b', 'This also links to [[main]] for info.');
    
    console.log('2. Simulating UI note loading (getting linkStats)...');
    const initialLoad = await service.listNotes();
    console.log('   main note inbound count:', initialLoad.linkStats['main']?.inbound);
    console.log('   main note inbound from:', initialLoad.linkStats['main']?.inboundFrom);
    
    console.log('3. Simulating user opening "main" note...');
    const noteContent = await service.readNote(mainNote.path);
    console.log('   Opened note title:', noteContent.metadata.title);
    
    console.log('4. Simulating user typing (adding a space)...');
    const newContent = noteContent.content + ' ';
    
    console.log('5. Simulating autosave...');
    const saveResult = await service.updateNote(mainNote.path, newContent);
    console.log('   Save successful:', saveResult.ok);
    
    console.log('6. Checking linkStats returned by save (this is what the UI uses)...');
    const postSaveLinkStats = saveResult.linkStats;
    console.log('   main note inbound count after save:', postSaveLinkStats['main']?.inbound);
    console.log('   main note inbound from after save:', postSaveLinkStats['main']?.inboundFrom);
    
    // This is the critical test - the UI uses this linkStats to refresh the backlinks panel
    if (postSaveLinkStats['main']?.inbound !== 2) {
      throw new Error('❌ BACKLINK ISSUE DETECTED: Save operation returned incorrect linkStats');
    }
    
    console.log('7. Simulating multiple typing sessions...');
    for (let i = 0; i < 5; i++) {
      const content = `This is my main note content. Edit number ${i + 1}.`;
      const result = await service.updateNote(mainNote.path, content);
      console.log(`   Edit ${i + 1}: main inbound count:`, result.linkStats['main']?.inbound);
      
      if (result.linkStats['main']?.inbound !== 2) {
        throw new Error(`❌ BACKLINK ISSUE DETECTED: Lost backlinks after edit ${i + 1}`);
      }
    }
    
    console.log('8. Testing that changes to linking notes also work correctly...');
    // Edit a note that links TO the main note
    const linkingNoteUpdate = await service.updateNote(refANote.path, 'This still references [[main]] note, but with new content.');
    console.log('   After editing linking note, main inbound count:', linkingNoteUpdate.linkStats['main']?.inbound);
    
    if (linkingNoteUpdate.linkStats['main']?.inbound !== 2) {
      throw new Error('❌ BACKLINK ISSUE DETECTED: Editing linking note affected target backlinks');
    }
    
    console.log('✅ UI BACKLINK BEHAVIOR TEST PASSED - Backlinks should display correctly in UI!');
    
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

testUIBacklinkSimulation().catch(console.error);
