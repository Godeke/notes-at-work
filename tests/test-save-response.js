/**
 * Simple test to check what saveNote returns
 */

const NotesService = require('../src/notesService');
const path = require('path');

async function testSaveNoteResponse() {
  console.log('=== Testing saveNote Response ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  console.log('1. Initial state...');
  const initial = await service.listNotes();
  const initialThirdNote = initial.linkStats['third-note'];
  const initialNewNote = initial.linkStats['new-note'];
  
  console.log('   third-note initial inbound:', initialThirdNote?.inboundFrom);
  console.log('   new-note initial inbound:', initialNewNote?.inboundFrom);
  
  console.log('\n2. Reading third-note content...');
  const thirdNotePath = 'data/notes/third-note.md';
  const thirdNote = await service.readNote(thirdNotePath);
  console.log('   Content length:', thirdNote.content.length);
  console.log('   Content preview:', JSON.stringify(thirdNote.content.slice(0, 100)));
  
  console.log('\n3. Adding a space and saving...');
  const modifiedContent = thirdNote.content + ' ';
  const saveResult = await service.updateNote(thirdNotePath, modifiedContent);
  
  console.log('   Save result keys:', Object.keys(saveResult));
  console.log('   Has linkStats:', !!saveResult.linkStats);
  
  if (saveResult.linkStats) {
    const afterSaveThirdNote = saveResult.linkStats['third-note'];
    const afterSaveNewNote = saveResult.linkStats['new-note'];
    
    console.log('   third-note after save inbound:', afterSaveThirdNote?.inboundFrom);
    console.log('   new-note after save inbound:', afterSaveNewNote?.inboundFrom);
    
    console.log('\n   Full linkStats returned:');
    Object.keys(saveResult.linkStats).forEach(slug => {
      const stats = saveResult.linkStats[slug];
      console.log(`     ${slug}: inbound=[${(stats.inboundFrom || []).join(',')}], outbound=[${(stats.outboundTo || []).join(',')}]`);
    });
  }
  
  console.log('\n=== Test Complete ===');
}

testSaveNoteResponse().catch(error => {
  console.error('❌ TEST FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
