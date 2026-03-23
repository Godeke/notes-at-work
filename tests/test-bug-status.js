const path = require('path');
const fs = require('fs');
const NotesService = require('../src/notesService');

async function testBacklinkBehavior() {
  console.log('🔍 Testing current backlink behavior...\n');
  
  const service = new NotesService();
  await service.initialize('./data');
  
  console.log('📊 Initial state:');
  const initialStats = service.indexManager.getLinkStats();
  console.log('third-note initial stats:', JSON.stringify(initialStats['third-note'], null, 2));
  
  // Simulate the exact scenario from our UI test
  console.log('\n📝 Simulating user editing third-note...');
  const thirdNoteContent = fs.readFileSync('./data/notes/third-note.md', 'utf8');
  console.log('Original content length:', thirdNoteContent.length);
  
  // Add some text like a user would
  const modifiedContent = thirdNoteContent + '\nUser typed some text here...';
  
  console.log('\n💾 Saving modified third-note (like autosave)...');
  const saveResult = await service.updateNote('third-note.md', modifiedContent);
  
  console.log('\n📊 After save:');
  console.log('Save result linkStats for third-note:', JSON.stringify(saveResult.linkStats['third-note'], null, 2));
  
  // This is the key question: does the save result show the correct inbound links?
  const hasCorrectInboundCount = saveResult.linkStats['third-note'].inbound === 1;
  console.log('\n🎯 RESULT:', hasCorrectInboundCount ? '✅ Bug is FIXED!' : '❌ Bug still exists!');
  
  if (!hasCorrectInboundCount) {
    console.log('Expected inbound: 1 (from second-note)');
    console.log('Actual inbound:', saveResult.linkStats['third-note'].inbound);
  }
  
  // Restore original content
  fs.writeFileSync('./data/notes/third-note.md', thirdNoteContent);
  console.log('\n🔄 Restored original content');
}

testBacklinkBehavior().catch(console.error);
