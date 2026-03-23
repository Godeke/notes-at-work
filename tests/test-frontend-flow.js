// This simulates the frontend validation and update logic
const NotesService = require('../src/notesService');
const path = require('path');

// Simulate the frontend's global state
let linkStats = {};
let linkStatsBackup = {};
let slugToPath = {};

// Simulate the validateLinkStats function from renderer.js
function validateLinkStats(stats, context = '') {
  console.log(`   validateLinkStats called for: ${context}`);
  
  if (!stats || typeof stats !== 'object') {
    console.log(`   validateLinkStats FAIL (${context}): not an object`);
    return false;
  }
  
  const keys = Object.keys(stats);
  const expectedNotes = Object.keys(slugToPath);
  
  console.log(`   validateLinkStats: checking ${keys.length} stats vs ${expectedNotes.length} expected notes`);
  
  // Check if we have stats for most of the known notes
  const missingNotes = expectedNotes.filter(slug => !stats[slug]);
  if (missingNotes.length > expectedNotes.length * 0.5) {
    console.log(`   validateLinkStats FAIL (${context}): too many missing notes - missing: [${missingNotes.join(',')}]`);
    return false;
  }
  
  // Check if any note has invalid structure
  for (const [slug, noteStats] of Object.entries(stats)) {
    if (!noteStats || typeof noteStats !== 'object') {
      console.log(`   validateLinkStats FAIL (${context}): ${slug} has invalid stats structure`);
      return false;
    }
    if (typeof noteStats.inbound !== 'number' || !Array.isArray(noteStats.inboundFrom)) {
      console.log(`   validateLinkStats FAIL (${context}): ${slug} has invalid inbound data - inbound: ${noteStats.inbound}, inboundFrom: ${noteStats.inboundFrom}`);
      return false;
    }
  }
  
  console.log(`   validateLinkStats PASS (${context}): looks good with ${keys.length} notes`);
  return true;
}

// Simulate updateGlobalLinkStats from renderer.js
function updateGlobalLinkStats(newStats) {
  console.log(`   updateGlobalLinkStats called with ${Object.keys(newStats).length} entries`);
  linkStats = newStats;
}

// Simulate the runAutosave logic from renderer.js
async function simulateRunAutosave(service, targetPath, newContent) {
  console.log('\\n=== Simulating Frontend runAutosave ===');
  
  try {
    console.log('1. Calling window.api.saveNote (service.updateNote)...');
    const res = await service.updateNote(targetPath, newContent);
    console.log(`   Save response received, has linkStats: ${!!(res && res.linkStats)}`);
    
    if (res && res.linkStats) { 
      const oldLinkStatsKeys = Object.keys(linkStats);
      const newLinkStatsKeys = Object.keys(res.linkStats);
      console.log(`   linkStats keys - old: [${oldLinkStatsKeys.join(',')}], new: [${newLinkStatsKeys.join(',')}]`);
      
      // Get the current note slug
      const slug = targetPath.split('/').pop().replace(/\.md$/,'');
      console.log(`   Current note slug: ${slug}`);
      console.log(`   BEFORE update - res.linkStats[${slug}]: ${JSON.stringify(res.linkStats[slug])}`);
      console.log(`   BEFORE update - current linkStats[${slug}]: ${JSON.stringify(linkStats[slug])}`);
      
      // Validate the new linkStats before using it
      if (validateLinkStats(res.linkStats, 'autosave response')) {
        updateGlobalLinkStats(res.linkStats); 
        linkStatsBackup = JSON.parse(JSON.stringify(res.linkStats)); // update backup
        console.log(`   linkStats updated successfully`);
        
        // Check the linkStats content immediately after update
        console.log(`   AFTER update - linkStats[${slug}]: ${JSON.stringify(linkStats[slug])}`);
        console.log(`   AFTER update - linkStats object identity: ${linkStats === res.linkStats}`);
      } else {
        console.log(`   WARNING - received invalid linkStats, using backup instead`);
        if (validateLinkStats(linkStatsBackup, 'backup')) {
          updateGlobalLinkStats(JSON.parse(JSON.stringify(linkStatsBackup))); // restore from backup
          console.log(`   restored linkStats from backup`);
        } else {
          console.log(`   ERROR - backup linkStats also invalid, keeping current`);
        }
      }
      
      const currentStats = linkStats[slug];
      console.log(`   current note (${slug}) stats: inbound=${currentStats?.inbound}, inboundFrom=[${(currentStats?.inboundFrom || []).join(',')}]`);
      
      // Simulate updateNoteListBadges() and refreshBacklinksPanel()
      console.log('2. Simulating UI updates...');
      if (currentStats) {
        console.log(`   Badge would show: ${currentStats.inbound} backlinks`);
        console.log(`   Backlinks panel would show: [${currentStats.inboundFrom.join(', ')}]`);
      } else {
        console.log(`   ❌ Badge would be empty - no stats for ${slug}!`);
        console.log(`   ❌ Backlinks panel would be empty!`);
      }
      
    } else {
      console.log('   no linkStats in response - UI would clear');
    }
    
    return res;
    
  } catch(e) { 
    console.log('   autosave error: '+e.message); 
    throw e;
  }
}

async function testFrontendAutosaveFlow() {
  console.log('=== Testing Frontend Auto-save Flow ===');
  
  try {
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    await service.initialize();
    console.log('✅ Service initialized');
    
    // Step 1: Initialize frontend state (like app startup)
    console.log('\\n1. Initializing frontend state...');
    const initialList = await service.listNotes();
    
    // Build slugToPath mapping (like frontend does)
    slugToPath = {};
    for (const note of initialList.notes) {
      slugToPath[note.slug] = note.path;
    }
    console.log(`   slugToPath mapping: ${JSON.stringify(slugToPath)}`);
    
    // Set initial linkStats (like frontend does on startup)
    linkStats = initialList.linkStats;
    linkStatsBackup = JSON.parse(JSON.stringify(initialList.linkStats));
    console.log(`   Initial linkStats loaded for ${Object.keys(linkStats).length} notes`);
    
    // Find a test target
    let targetNote = null;
    let targetPath = null;
    
    for (const note of initialList.notes) {
      const slug = note.slug;
      const stats = linkStats[slug];
      if (stats && stats.inbound > 0) {
        targetNote = slug;
        targetPath = note.path;
        console.log(`   Selected target: ${targetNote} with ${stats.inbound} backlinks`);
        break;
      }
    }
    
    if (!targetNote) {
      console.log('❌ No notes with backlinks found');
      return;
    }
    
    // Step 2: Simulate user editing and auto-save
    console.log('\\n2. User edits note and auto-save triggers...');
    const noteContent = await service.readNote(targetPath);
    const modifiedContent = noteContent.content + '\\n<!-- Frontend test edit -->';
    
    const initialStats = linkStats[targetNote];
    console.log(`   BEFORE auto-save - ${targetNote}: ${initialStats.inbound} backlinks [${initialStats.inboundFrom.join(', ')}]`);
    
    // Step 3: Run the simulated frontend auto-save
    await simulateRunAutosave(service, targetPath, modifiedContent);
    
    // Step 4: Check final state
    const finalStats = linkStats[targetNote];
    console.log(`\\n3. Final state check:`);
    console.log(`   AFTER auto-save - ${targetNote}: ${finalStats ? finalStats.inbound : 0} backlinks`);
    
    if (!finalStats || finalStats.inbound === 0) {
      console.log('\\n❌ ISSUE REPRODUCED: Frontend auto-save cleared the backlinks!');
      console.log('   This matches the user-reported problem.');
    } else if (finalStats.inbound === initialStats.inbound) {
      console.log('\\n✅ SUCCESS: Frontend auto-save maintained backlinks correctly');
    } else {
      console.log('\\nℹ️  INFO: Backlink count changed during auto-save');
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  }
}

testFrontendAutosaveFlow();
