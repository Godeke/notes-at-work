const NotesService = require('../src/notesService');

async function testFrontendSaveSimulation() {
  console.log('=== Testing Frontend Save Simulation ===\n');
  
  const service = new NotesService();
  await service.initialize();
  
  // Create a test note like the frontend would
  console.log('1. Creating note via service...');
  const testNote = await service.createNoteWithSlug('Frontend Test', 'frontend-test', 
    'Original content line 1\nOriginal content line 2');
  
  console.log(`Created: ${testNote.path}`);
  
  // Read the note like the frontend would
  let { content } = await service.readNote(testNote.path);
  console.log('\n2. Initial content read by frontend:');
  console.log(`Lines: ${content.split('\n').length}`);
  console.log(`Preview: ${JSON.stringify(content.substring(0, 50))}...`);
  
  // Simulate frontend editing and saving (like what happens in renderer.js)
  console.log('\n3. Simulating frontend edits...');
  
  const edits = [
    'Original content line 1\nOriginal content line 2\nAdded by user',
    'Original content line 1\nOriginal content line 2\nAdded by user\nMore content',
    'Original content line 1\nOriginal content line 2\nAdded by user\nMore content\n\nFinal paragraph'
  ];
  
  for (let i = 0; i < edits.length; i++) {
    console.log(`\n  Edit ${i + 1}:`);
    
    // Frontend saves via updateNote
    await service.updateNote(testNote.path, edits[i]);
    
    // Frontend reads back the content
    const { content: readBack } = await service.readNote(testNote.path);
    
    console.log(`    Saved content length: ${edits[i].length}`);
    console.log(`    Read back length: ${readBack.length}`);
    console.log(`    Lines after save: ${readBack.split('\n').length}`);
    console.log(`    Content matches: ${readBack === edits[i]}`);
    
    if (readBack !== edits[i]) {
      console.log(`    ❌ CONTENT MISMATCH!`);
      console.log(`    Expected: ${JSON.stringify(edits[i])}`);
      console.log(`    Got:      ${JSON.stringify(readBack)}`);
      return;
    }
  }
  
  console.log('\n✅ All frontend save simulations passed!');
  
  // Cleanup
  await service.deleteNote(testNote.path);
  console.log('\nTest complete.');
}

testFrontendSaveSimulation().catch(console.error);
