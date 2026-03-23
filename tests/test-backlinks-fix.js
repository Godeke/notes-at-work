/**
 * Test to verify the backlinks fix works correctly
 */

const NotesService = require('../src/notesService');
const path = require('path');

async function testBacklinksFix() {
  console.log('=== Testing Backlinks Fix ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  console.log('1. Verifying current backlink setup...');
  const initialResult = await service.listNotes();
  const targetStats = initialResult.linkStats['target'];
  console.log('   Target note backlinks:', targetStats?.inboundFrom || []);
  console.log('   Target note inbound count:', targetStats?.inbound || 0);
  
  if (!targetStats || targetStats.inbound === 0) {
    console.log('   ❌ No backlinks found for target note. Please run setup-backlink-test.js first.');
    return;
  }
  
  console.log('2. Simulating editing target note (like user typing)...');
  const currentPath = 'data/notes/target.md';
  const noteContent = await service.readNote(currentPath);
  console.log('   Original content:', JSON.stringify(noteContent.content));
  
  // Simulate user adding content
  const modifiedContent = noteContent.content + ' Additional content added during edit.';
  console.log('   Modified content:', JSON.stringify(modifiedContent));
  
  console.log('3. Simulating autosave...');
  const saveResult = await service.updateNote(currentPath, modifiedContent);
  console.log('   Save successful:', saveResult.ok);
  console.log('   Save returned linkStats keys:', Object.keys(saveResult.linkStats));
  
  const postSaveTargetStats = saveResult.linkStats['target'];
  console.log('   Post-save target backlinks:', postSaveTargetStats?.inboundFrom || []);
  console.log('   Post-save target inbound count:', postSaveTargetStats?.inbound || 0);
  
  console.log('4. Verifying fix effectiveness...');
  if (postSaveTargetStats && postSaveTargetStats.inbound === targetStats.inbound) {
    console.log('   ✅ BACKLINKS PRESERVED! Fix is working correctly.');
    console.log('   - Inbound count maintained:', postSaveTargetStats.inbound);
    console.log('   - Backlinks maintained:', postSaveTargetStats.inboundFrom);
  } else {
    console.log('   ❌ BACKLINKS LOST! Fix may need more work.');
    console.log('   - Expected inbound count:', targetStats.inbound);
    console.log('   - Actual inbound count:', postSaveTargetStats?.inbound || 0);
  }
  
  console.log('5. Testing multiple save cycles...');
  let currentContent = modifiedContent;
  for (let i = 0; i < 3; i++) {
    currentContent = currentContent + ` Edit cycle ${i + 1}.`;
    const cycleResult = await service.updateNote(currentPath, currentContent);
    const cycleTargetStats = cycleResult.linkStats['target'];
    
    console.log(`   Cycle ${i + 1}: inbound count = ${cycleTargetStats?.inbound || 0}`);
    
    if (!cycleTargetStats || cycleTargetStats.inbound !== targetStats.inbound) {
      console.log(`   ❌ BACKLINKS LOST in cycle ${i + 1}!`);
      break;
    }
  }
  
  console.log('\n=== Fix Test Complete ===');
}

testBacklinksFix().catch(error => {
  console.error('❌ TEST FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
