/**
 * Debug script to check the exact state of linkGraph during operations
 */

const NotesService = require('../src/notesService');
const path = require('path');

async function debugLinkGraphState() {
  console.log('=== Debug LinkGraph State ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  console.log('1. Before initialization...');
  console.log('   titleIndex keys:', Object.keys(service.indexManager.titleIndex));
  console.log('   linkGraph.outbound keys:', Object.keys(service.indexManager.linkGraph.outbound));
  console.log('   linkGraph.inbound keys:', Object.keys(service.indexManager.linkGraph.inbound));
  
  console.log('\n2. After loadIndexes...');
  await service.indexManager.loadIndexes();
  console.log('   titleIndex keys:', Object.keys(service.indexManager.titleIndex));
  console.log('   linkGraph.outbound keys:', Object.keys(service.indexManager.linkGraph.outbound));
  console.log('   linkGraph.inbound keys:', Object.keys(service.indexManager.linkGraph.inbound));
  
  // Show current state for key notes
  console.log('\n3. Current linkGraph state:');
  console.log('   third-note outbound:', service.indexManager.linkGraph.outbound['third-note']);
  console.log('   third-note inbound:', service.indexManager.linkGraph.inbound['third-note']);
  console.log('   new-note outbound:', service.indexManager.linkGraph.outbound['new-note']);
  console.log('   new-note inbound:', service.indexManager.linkGraph.inbound['new-note']);
  console.log('   second-note outbound:', service.indexManager.linkGraph.outbound['second-note']);
  console.log('   second-note inbound:', service.indexManager.linkGraph.inbound['second-note']);
  
  console.log('\n4. getLinkStats() before update:');
  const statsBefore = service.indexManager.getLinkStats();
  console.log('   third-note:', statsBefore['third-note']);
  console.log('   new-note:', statsBefore['new-note']);
  console.log('   second-note:', statsBefore['second-note']);
  
  console.log('\n5. Simulating updateNote on third-note...');
  const thirdNotePath = 'data/notes/third-note.md';
  const thirdNote = await service.readNote(thirdNotePath);
  const modifiedContent = thirdNote.content + ' ';
  
  console.log('   Before updateNoteTokensAndLinks:');
  console.log('     third-note inbound:', service.indexManager.linkGraph.inbound['third-note']);
  console.log('     new-note inbound:', service.indexManager.linkGraph.inbound['new-note']);
  
  // Call the exact method that updateNote calls
  const fullPath = path.join(process.cwd(), thirdNotePath);
  service.indexManager.updateNoteTokensAndLinks(
    fullPath, 
    thirdNote.metadata.title || path.basename(fullPath, '.md'), 
    modifiedContent
  );
  
  console.log('   After updateNoteTokensAndLinks:');
  console.log('     third-note inbound:', service.indexManager.linkGraph.inbound['third-note']);
  console.log('     new-note inbound:', service.indexManager.linkGraph.inbound['new-note']);
  console.log('     second-note outbound:', service.indexManager.linkGraph.outbound['second-note']);
  
  console.log('\n6. getLinkStats() after update:');
  const statsAfter = service.indexManager.getLinkStats();
  console.log('   third-note:', statsAfter['third-note']);
  console.log('   new-note:', statsAfter['new-note']);
  console.log('   second-note:', statsAfter['second-note']);
  
  console.log('\n=== Debug Complete ===');
}

debugLinkGraphState().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
