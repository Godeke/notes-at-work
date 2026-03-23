/**
 * Test to verify that the main application service works correctly
 */

async function testMainServiceBehavior() {
  console.log('=== Testing Main Service Behavior ===');
  
  // Simulate exactly what main.js does
  const NotesService = require('../src/notesService');
  const notesService = new NotesService(); // No settings = use defaults
  await notesService.initialize();
  
  console.log('1. After initialize, listNotes():');
  const list = await notesService.listNotes();
  console.log('   Notes count:', list.notes.length);
  console.log('   LinkStats keys:', Object.keys(list.linkStats));
  
  Object.keys(list.linkStats).forEach(slug => {
    const stats = list.linkStats[slug];
    console.log(`   ${slug}: inbound=[${(stats.inboundFrom || []).join(',')}], outbound=[${(stats.outboundTo || []).join(',')}]`);
  });
  
  console.log('\n2. Updating third-note...');
  const thirdNotePath = 'data/notes/third-note.md';
  const thirdNote = await notesService.readNote(thirdNotePath);
  const modifiedContent = thirdNote.content + ' x';
  
  const saveResult = await notesService.updateNote(thirdNotePath, modifiedContent);
  console.log('   Save result linkStats keys:', Object.keys(saveResult.linkStats));
  
  Object.keys(saveResult.linkStats).forEach(slug => {
    const stats = saveResult.linkStats[slug];
    console.log(`   ${slug}: inbound=[${(stats.inboundFrom || []).join(',')}], outbound=[${(stats.outboundTo || []).join(',')}]`);
  });
  
  console.log('\n3. After update, listNotes():');
  const listAfter = await notesService.listNotes();
  console.log('   Notes count:', listAfter.notes.length);
  console.log('   LinkStats keys:', Object.keys(listAfter.linkStats));
  
  Object.keys(listAfter.linkStats).forEach(slug => {
    const stats = listAfter.linkStats[slug];
    console.log(`   ${slug}: inbound=[${(stats.inboundFrom || []).join(',')}], outbound=[${(stats.outboundTo || []).join(',')}]`);
  });
  
  console.log('\n=== Test Complete ===');
}

testMainServiceBehavior().catch(error => {
  console.error('❌ TEST FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
