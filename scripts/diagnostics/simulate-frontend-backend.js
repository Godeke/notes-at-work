/**
 * Test to simulate the exact frontend-backend interaction during editing
 */

const NotesService = require('./src/notesService');
const path = require('path');

async function simulateFrontendBackendInteraction() {
  console.log('=== Simulating Frontend-Backend Interaction ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  console.log('1. Initialize service (like main process does)...');
  await service.initialize();
  
  console.log('2. Simulate loadNotes() call from frontend...');
  const loadNotesResult = await service.listNotes();
  console.log('   Notes count:', loadNotesResult.notes.length);
  console.log('   LinkStats keys:', Object.keys(loadNotesResult.linkStats));
  
  // Simulate frontend state
  let linkStats = loadNotesResult.linkStats;
  const slugToPath = Object.fromEntries(loadNotesResult.notes.map(n => [n.slug, n.path]));
  
  console.log('   Target note linkStats:', linkStats['target']);
  
  console.log('3. Simulate opening target note (like openNote())...');
  const currentPath = 'data/notes/target.md';
  const noteContent = await service.readNote(currentPath);
  console.log('   Note content:', JSON.stringify(noteContent.content));
  
  console.log('4. Simulate refreshBacklinksPanel() on open...');
  const currentSlug = currentPath.split('/').pop().replace(/\.md$/, '');
  const currentLinkStat = linkStats[currentSlug];
  const inbound = (currentLinkStat && currentLinkStat.inboundFrom) || [];
  console.log('   Current slug:', currentSlug);
  console.log('   Current linkStat exists:', !!currentLinkStat);
  console.log('   Inbound backlinks:', inbound);
  console.log('   Should show:', inbound.length === 0 ? 'None' : `${inbound.length} backlinks`);
  
  console.log('5. Simulate user typing (adding a space)...');
  const modifiedContent = noteContent.content + ' ';
  console.log('   Modified content:', JSON.stringify(modifiedContent));
  
  console.log('6. Simulate autosave (like runAutosave())...');
  const saveResult = await service.updateNote(currentPath, modifiedContent);
  console.log('   Save result has linkStats:', !!saveResult.linkStats);
  
  if (saveResult.linkStats) {
    console.log('   Save linkStats keys:', Object.keys(saveResult.linkStats));
    console.log('   Save linkStats for target:', saveResult.linkStats['target']);
    
    // Simulate frontend updating linkStats
    const oldLinkStatsKeys = Object.keys(linkStats);
    linkStats = saveResult.linkStats;
    const newLinkStatsKeys = Object.keys(linkStats);
    
    console.log('   Old linkStats keys:', oldLinkStatsKeys);
    console.log('   New linkStats keys:', newLinkStatsKeys);
    
    console.log('7. Simulate refreshBacklinksPanel() after save...');
    const updatedLinkStat = linkStats[currentSlug];
    const updatedInbound = (updatedLinkStat && updatedLinkStat.inboundFrom) || [];
    
    console.log('   Updated linkStat exists:', !!updatedLinkStat);
    console.log('   Updated inbound backlinks:', updatedInbound);
    console.log('   Would show:', updatedInbound.length === 0 ? 'None' : `${updatedInbound.length} backlinks`);
    
    if (updatedInbound.length === 0) {
      console.log('   ❌ BUG REPRODUCED: Backlinks would show as "None"!');
      console.log('   Debug info:');
      console.log('     - linkStats keys:', Object.keys(linkStats));
      console.log('     - linkStats[target]:', linkStats['target']);
      console.log('     - slugToPath keys:', Object.keys(slugToPath));
      console.log('     - slugToPath mapping for inbound links:');
      Object.keys(linkStats).forEach(slug => {
        if (linkStats[slug].outboundTo && linkStats[slug].outboundTo.includes('target')) {
          console.log(`       ${slug} -> ${slugToPath[slug]} (outbound to target)`);
        }
      });
    } else {
      console.log('   ✅ Backlinks preserved correctly after save');
    }
  }
  
  console.log('\n=== Simulation Complete ===');
}

simulateFrontendBackendInteraction().catch(error => {
  console.error('❌ SIMULATION FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
