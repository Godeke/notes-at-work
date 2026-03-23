const NotesService = require('../src/notesService');
const path = require('path');

async function debugExactUserScenario() {
  console.log('=== Debug Exact User Scenario ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  console.log('\n1. Simulating frontend loadNotes():');
  const loadResponse = await service.listNotes();
  const notes = Array.isArray(loadResponse) ? loadResponse : (loadResponse.notes || []);
  console.log(`loadNotes: received ${notes.length} notes, has linkStats: ${!!loadResponse.linkStats}`);
  
  let linkStats = {};
  if(loadResponse.linkStats) {
    linkStats = loadResponse.linkStats;
    console.log(`loadNotes: linkStats loaded with ${Object.keys(linkStats).length} entries`);
    
    // Show key stats like in the user's log
    ['new-note', 'second-note', 'target', 'third-note'].forEach(slug => {
      if (linkStats[slug]) {
        const stats = linkStats[slug];
        console.log(`${slug}: inbound=${stats.inbound}, inboundFrom=[${(stats.inboundFrom || []).join(',')}]`);
      }
    });
  }
  
  console.log('\n2. Simulating opening third-note.md:');
  const noteContent = await service.readNote('data/notes/third-note.md');
  console.log('Opened note data/notes/third-note.md');
  
  const slug = 'third-note';
  const currentStats = linkStats[slug];
  console.log(`openNote: current note (${slug}) linkStats: inbound=${currentStats?.inbound}, inboundFrom=[${(currentStats?.inboundFrom || []).join(',')}]`);
  
  console.log('\n3. Simulating user edit + autosave:');
  // User adds some text
  const editedContent = noteContent.content.trim() + '\n\nSome user edit...';
  console.log('Input event: rendering preview and scheduling autosave');
  
  console.log(`runAutosave: saving data/notes/third-note.md`);
  const saveResponse = await service.updateNote('data/notes/third-note.md', editedContent);
  console.log(`runAutosave: save response received, has linkStats: ${!!(saveResponse && saveResponse.linkStats)}`);
  
  if(saveResponse && saveResponse.linkStats) {
    const oldLinkStatsKeys = Object.keys(linkStats);
    const newLinkStatsKeys = Object.keys(saveResponse.linkStats);
    console.log(`runAutosave: linkStats keys - old: [${oldLinkStatsKeys.join(',')}], new: [${newLinkStatsKeys.join(',')}]`);
    
    // This is the frontend safety check that might be causing issues
    const totalKnownNotes = 4; // We know there are 4 notes
    if (newLinkStatsKeys.length >= Math.max(1, totalKnownNotes * 0.5)) {
      linkStats = saveResponse.linkStats;
      console.log(`runAutosave: linkStats updated successfully`);
    } else {
      console.log(`runAutosave: WARNING - received incomplete linkStats (${newLinkStatsKeys.length}/${totalKnownNotes} notes), preserving old linkStats`);
    }
    
    const updatedStats = linkStats[slug];
    console.log(`runAutosave: current note (${slug}) stats: inbound=${updatedStats?.inbound}, inboundFrom=[${(updatedStats?.inboundFrom || []).join(',')}]`);
  }
  
  console.log('\n4. Detailed investigation of linkStats content:');
  console.log('New linkStats object structure:');
  if (saveResponse?.linkStats) {
    Object.keys(saveResponse.linkStats).forEach(slug => {
      const stats = saveResponse.linkStats[slug];
      console.log(`  ${slug}:`, JSON.stringify(stats, null, 4));
    });
  }
  
  console.log('\n=== Debug Complete ===');
}

debugExactUserScenario().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
