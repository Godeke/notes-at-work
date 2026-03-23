const NotesService = require('../src/notesService');
const path = require('path');

async function debugBacklinkLoss() {
  console.log('=== Debug Backlink Loss Issue ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  console.log('\n1. Initial state after initialization:');
  const initialStats = service.getLinkStats();
  console.log('   Initial linkStats for third-note:', JSON.stringify(initialStats['third-note'], null, 2));
  console.log('   Initial linkStats for second-note:', JSON.stringify(initialStats['second-note'], null, 2));
  
  // Read the current content of third-note
  const currentContent = await service.readNote('data/notes/third-note.md');
  console.log('\n2. Current third-note content:');
  console.log('   Content length:', currentContent.content.length);
  console.log('   Content:', JSON.stringify(currentContent.content));
  
  // Extract links that should be found
  const extractedLinks = service.indexManager.extractLinks(currentContent.content);
  console.log('   Extracted outbound links from third-note:', extractedLinks);
  
  console.log('\n3. Link graph state before save:');
  const lg = service.indexManager.linkGraph;
  console.log('   outbound[third-note]:', lg.outbound['third-note']);
  console.log('   inbound[third-note]:', lg.inbound['third-note']);
  console.log('   outbound[second-note]:', lg.outbound['second-note']);
  
  console.log('\n4. Simulating a save operation (updateNote):');
  // Simulate what happens when the frontend saves
  const saveResponse = await service.updateNote('data/notes/third-note.md', currentContent.content);
  
  console.log('\n5. Link graph state after save:');
  const lgAfter = service.indexManager.linkGraph;
  console.log('   outbound[third-note]:', lgAfter.outbound['third-note']);
  console.log('   inbound[third-note]:', lgAfter.inbound['third-note']);
  console.log('   outbound[second-note]:', lgAfter.outbound['second-note']);
  
  console.log('\n6. Final linkStats after save:');
  const finalStats = saveResponse.linkStats;
  console.log('   Final linkStats for third-note:', JSON.stringify(finalStats['third-note'], null, 2));
  console.log('   Final linkStats for second-note:', JSON.stringify(finalStats['second-note'], null, 2));
  
  console.log('\n7. Checking second-note content for [[third-note]] reference:');
  const secondNoteContent = await service.readNote('data/notes/second-note.md');
  const hasThirdNoteRef = secondNoteContent.content.includes('[[third-note]]');
  console.log('   second-note contains [[third-note]]:', hasThirdNoteRef);
  console.log('   second-note outbound links:', service.indexManager.extractLinks(secondNoteContent.content));
  
  console.log('\n=== Debug Complete ===');
}

debugBacklinkLoss().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
