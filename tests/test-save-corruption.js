/**
 * Test what happens during a single save operation
 */

const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

async function testSaveCorruption() {
  console.log('=== Test Save Corruption ===');
  
  console.log('1. Reading title_index.json before test:');
  const beforeRaw = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  const beforeParsed = JSON.parse(beforeRaw);
  console.log('   Keys before:', Object.keys(beforeParsed));
  
  console.log('\n2. Creating service and initializing:');
  const service = new NotesService();
  await service.initialize();
  
  console.log('\n3. Reading title_index.json after service.initialize():');
  const afterInitRaw = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  const afterInitParsed = JSON.parse(afterInitRaw);
  console.log('   Keys after init:', Object.keys(afterInitParsed));
  
  console.log('\n4. Doing a simple updateNote operation:');
  const thirdNotePath = 'data/notes/third-note.md';
  const thirdNote = await service.readNote(thirdNotePath);
  const modifiedContent = thirdNote.content + ' TEST';
  
  console.log('\n5. Before updateNote - checking title_index.json:');
  const beforeUpdateRaw = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  const beforeUpdateParsed = JSON.parse(beforeUpdateRaw);
  console.log('   Keys before update:', Object.keys(beforeUpdateParsed));
  
  await service.updateNote(thirdNotePath, modifiedContent);
  
  console.log('\n6. After updateNote - checking title_index.json:');
  const afterUpdateRaw = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  const afterUpdateParsed = JSON.parse(afterUpdateRaw);
  console.log('   Keys after update:', Object.keys(afterUpdateParsed));
  
  if (Object.keys(afterUpdateParsed).length !== 4) {
    console.log('   🚨 CORRUPTION DETECTED! Expected 4 keys, got:', Object.keys(afterUpdateParsed).length);
    console.log('   Lost keys:', Object.keys(beforeUpdateParsed).filter(k => !afterUpdateParsed[k]));
  } else {
    console.log('   ✅ No corruption detected');
  }
  
  console.log('\n=== Test Complete ===');
}

testSaveCorruption().catch(error => {
  console.error('❌ TEST FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
