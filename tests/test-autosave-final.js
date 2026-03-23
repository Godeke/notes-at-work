const NotesService = require('../src/notesService');
const path = require('path');

async function testAutosaveBacklinksBehavior() {
  console.log('=== Testing Auto-save Backlinks Behavior ===');
  
  try {
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    await service.initialize();
    console.log('✅ Service initialized');
    
    // Step 1: Get initial state
    console.log('\\n1. Getting initial note list...');
    const initialList = await service.listNotes();
    
    // Find a note with backlinks to test
    let targetNote = null;
    let targetPath = null;
    let initialBacklinks = 0;
    
    for (const note of initialList.notes) {
      const slug = note.slug;
      const stats = initialList.linkStats[slug];
      if (stats && stats.inbound > 0) {
        targetNote = slug;
        targetPath = note.path;
        initialBacklinks = stats.inbound;
        console.log(`   Selected target: ${targetNote} (${initialBacklinks} backlinks)`);
        console.log(`   Initial backlinks from: [${stats.inboundFrom.join(', ')}]`);
        break;
      }
    }
    
    if (!targetNote) {
      console.log('❌ No notes with backlinks found for testing');
      return;
    }
    
    // Step 2: Read the current content
    console.log('\\n2. Reading target note content...');
    const noteContent = await service.readNote(targetPath);
    console.log(`   Read ${noteContent.content.length} characters`);
    
    // Step 3: Simulate auto-save scenario (user types and auto-save triggers)
    console.log('\\n3. Simulating auto-save...');
    
    const originalContent = noteContent.content;
    const modifiedContent = originalContent + '\\n\\n<!-- Test edit at ' + new Date().toISOString() + ' -->';
    
    console.log(`   Adding ${modifiedContent.length - originalContent.length} characters`);
    
    // This simulates exactly what the frontend does: window.api.saveNote -> service.updateNote
    const saveResponse = await service.updateNote(targetPath, modifiedContent);
    
    console.log(`\\n4. Save results:`);
    console.log(`   Save successful: ${saveResponse.ok}`);
    console.log(`   Response includes linkStats: ${!!saveResponse.linkStats}`);
    
    if (saveResponse.linkStats) {
      const afterStats = saveResponse.linkStats[targetNote];
      
      console.log(`\\n5. Backlinks comparison:`);
      console.log(`   Before save: ${initialBacklinks} backlinks`);
      console.log(`   After save:  ${afterStats ? afterStats.inbound : 0} backlinks`);
      
      if (afterStats) {
        console.log(`   After backlinks from: [${afterStats.inboundFrom.join(', ')}]`);
      }
      
      // Check if backlinks were lost
      if (initialBacklinks > 0 && (!afterStats || afterStats.inbound === 0)) {
        console.log('\\n❌ CRITICAL ISSUE: Backlinks were lost during auto-save!');
        console.log('   This matches the user-reported problem.');
        
        // Additional debugging
        console.log('\\n   Debugging information:');
        console.log(`   - Target note: ${targetNote}`);
        console.log(`   - Target path: ${targetPath}`);
        console.log(`   - Initial linkStats keys: [${Object.keys(initialList.linkStats).join(', ')}]`);
        console.log(`   - After save linkStats keys: [${Object.keys(saveResponse.linkStats).join(', ')}]`);
        console.log(`   - After save ${targetNote} entry: ${JSON.stringify(afterStats)}`);
        
      } else if (afterStats && afterStats.inbound === initialBacklinks) {
        console.log('\\n✅ SUCCESS: Backlinks maintained during auto-save');
        console.log('   The fast backlinks system is working correctly.');
        
      } else {
        console.log('\\nℹ️  INFO: Backlink count changed');
        console.log(`   This could be normal if links were added/removed by the edit.`);
      }
      
      // Validate the structure for frontend compatibility
      console.log('\\n6. Frontend compatibility check:');
      let allValid = true;
      const statsToCheck = saveResponse.linkStats;
      
      for (const [slug, stats] of Object.entries(statsToCheck)) {
        const hasRequired = stats && 
          typeof stats.inbound === 'number' &&
          Array.isArray(stats.inboundFrom) &&
          typeof stats.outbound === 'number' &&
          Array.isArray(stats.outboundTo);
          
        if (!hasRequired) {
          console.log(`   ❌ ${slug}: Missing required fields`);
          allValid = false;
        }
        
        const countsMatch = stats.inbound === stats.inboundFrom.length &&
          stats.outbound === stats.outboundTo.length;
          
        if (!countsMatch) {
          console.log(`   ❌ ${slug}: Count/array mismatch`);
          allValid = false;
        }
      }
      
      if (allValid) {
        console.log('   ✅ All linkStats entries are valid for frontend');
      } else {
        console.log('   ❌ Some linkStats entries have issues');
      }
      
    } else {
      console.log('\\n❌ CRITICAL: No linkStats in save response!');
      console.log('   This would definitely cause the frontend to clear backlinks.');
    }
    
    console.log('\\n=== Test Complete ===');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  }
}

testAutosaveBacklinksBehavior();
