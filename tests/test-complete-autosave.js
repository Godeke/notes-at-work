const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

async function testFrontendAPIScenario() {
  console.log('=== Testing Frontend API Auto-save Scenario ===');
  
  try {
    // Initialize the service exactly like main.js would
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    await service.initialize();
    console.log('✅ Service initialized');
    
    // Step 1: Get initial list (like frontend does on startup)
    console.log('\\n1. Getting initial note list...');
    const initialList = await service.listNotes();
    
    console.log(`   Found ${initialList.notes.length} notes`);
    console.log(`   LinkStats has ${Object.keys(initialList.linkStats).length} entries`);
    
    // Find a note with backlinks
    let targetNote = null;
    let targetPath = null;
    let initialBacklinks = 0;
    
    for (const note of initialList.notes) {
      const slug = note.slug;  // slug is already provided correctly
      const stats = initialList.linkStats[slug];
      console.log(`   Checking ${slug}: ${stats ? stats.inbound : 0} backlinks`);
      if (stats && stats.inbound > 0) {
        targetNote = slug;
        targetPath = note.path;
        initialBacklinks = stats.inbound;
        console.log(`   ✅ Selected target: ${targetNote} (${initialBacklinks} backlinks)`);
        break;
      }
    }
    
    if (!targetNote) {
      console.log('❌ No notes with backlinks found for testing');
      return;
    }
    
    // Step 2: Read the note (like opening it in frontend)
    console.log('\\n2. Reading target note...');
    const noteContent = await service.readNote(targetPath);
    console.log(`   Read ${noteContent.content.length} characters`);
    console.log(`   LinkStats for ${targetNote}: ${JSON.stringify(noteContent.linkStats[targetNote])}`);
    
    // Step 3: Simulate user typing and auto-save
    console.log('\\n3. Simulating auto-save scenario...');
    
    const originalContent = noteContent.content;
    const modifiedContent = originalContent + '\\n\\n<!-- Auto-save test at ' + new Date().toISOString() + ' -->';
    
    console.log(`   Original content length: ${originalContent.length}`);
    console.log(`   Modified content length: ${modifiedContent.length}`);
    
    // This is the exact call that renderer.js makes in runAutosave
    console.log('\\n4. Calling updateNote (simulating window.api.saveNote)...');
    const updateResult = await service.updateNote(targetPath, modifiedContent);
    
    console.log(`   Update successful: ${updateResult.ok}`);
    console.log(`   Response has linkStats: ${!!updateResult.linkStats}`);
    
    if (updateResult.linkStats) {
      const updatedStats = updateResult.linkStats[targetNote];
      console.log(`   Updated stats for ${targetNote}: ${JSON.stringify(updatedStats)}`);
      
      // Compare with initial
      const backlinksLost = initialBacklinks > 0 && (!updatedStats || updatedStats.inbound === 0);
      const backlinksMaintained = updatedStats && updatedStats.inbound === initialBacklinks;
      
      console.log('\\n5. Backlinks analysis:');
      console.log(`   Initial backlinks: ${initialBacklinks}`);
      console.log(`   Final backlinks: ${updatedStats ? updatedStats.inbound : 0}`);
      
      if (backlinksLost) {
        console.log('❌ ISSUE: Backlinks were lost during auto-save!');
        
        // Show detailed debugging info
        console.log('\\n   DEBUGGING INFO:');
        console.log(`   Before save - ${targetNote} had ${initialBacklinks} backlinks`);
        console.log(`   After save - ${targetNote} has ${updatedStats?.inbound || 0} backlinks`);
        console.log(`   All linkStats keys after save: [${Object.keys(updateResult.linkStats).join(', ')}]`);
        
      } else if (backlinksMaintained) {
        console.log('✅ SUCCESS: Backlinks maintained during auto-save');
      } else {
        console.log('ℹ️  INFO: Backlink count changed (could be normal)');
      }
      
    } else {
      console.log('❌ ERROR: No linkStats in update response!');
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  }
}

testFrontendAPIScenario();
