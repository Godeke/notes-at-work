const NotesService = require('../src/notesService');
const path = require('path');

async function debugBackendSaveIssue() {
  console.log('=== Debug Backend Save Issue ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  console.log('\n1. Initial state after initialization:');
  const initialStats = service.getLinkStats();
  console.log('   third-note initial stats:', JSON.stringify(initialStats['third-note'], null, 2));
  console.log('   second-note initial stats:', JSON.stringify(initialStats['second-note'], null, 2));
  
  // Check the link graph directly
  console.log('\n2. Direct link graph inspection:');
  const lg = service.indexManager.linkGraph;
  console.log('   outbound[third-note]:', lg.outbound['third-note']);
  console.log('   inbound[third-note]:', lg.inbound['third-note']);
  console.log('   outbound[second-note]:', lg.outbound['second-note']);
  console.log('   inbound[second-note]:', lg.inbound['second-note']);
  
  // Read current content
  const currentNote = await service.readNote('data/notes/third-note.md');
  console.log('\n3. Current content analysis:');
  console.log('   Content length:', currentNote.content.length);
  console.log('   Extracted outbound links:', service.indexManager.extractLinks(currentNote.content));
  
  // Check what second-note contains
  const secondNote = await service.readNote('data/notes/second-note.md');
  console.log('\n4. Second-note analysis:');
  console.log('   Second-note outbound links:', service.indexManager.extractLinks(secondNote.content));
  console.log('   Contains [[third-note]]:', secondNote.content.includes('[[third-note]]'));
  
  // Now simulate the exact save operation that's failing
  console.log('\n5. Simulating the failing save operation...');
  console.log('   Calling updateNote with current content...');
  
  // This is exactly what the frontend does
  const saveResult = await service.updateNote('data/notes/third-note.md', currentNote.content);
  
  console.log('\n6. Save result analysis:');
  console.log('   Has linkStats:', !!saveResult.linkStats);
  console.log('   third-note result stats:', JSON.stringify(saveResult.linkStats['third-note'], null, 2));
  console.log('   second-note result stats:', JSON.stringify(saveResult.linkStats['second-note'], null, 2));
  
  // Check link graph after save
  console.log('\n7. Link graph after save:');
  const lgAfter = service.indexManager.linkGraph;
  console.log('   outbound[third-note]:', lgAfter.outbound['third-note']);
  console.log('   inbound[third-note]:', lgAfter.inbound['third-note']);
  console.log('   outbound[second-note]:', lgAfter.outbound['second-note']);
  
  // Check if the issue is in the updateLinksForNote method
  console.log('\n8. Testing updateLinksForNote in isolation...');
  
  // Reset to good state first
  await service.initialize();
  console.log('   After re-init - inbound[third-note]:', service.indexManager.linkGraph.inbound['third-note']);
  
  // Now call updateLinksForNote for third-note only
  const fullPath = path.join(process.cwd(), 'data/notes/third-note.md');
  service.indexManager.updateLinksForNote(fullPath, currentNote.content);
  
  console.log('   After updateLinksForNote - inbound[third-note]:', service.indexManager.linkGraph.inbound['third-note']);
  console.log('   After updateLinksForNote - outbound[second-note]:', service.indexManager.linkGraph.outbound['second-note']);
  
  console.log('\n=== Debug Complete ===');
}

debugBackendSaveIssue().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
