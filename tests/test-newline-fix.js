const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

async function testNewlineRegression() {
  console.log('=== Testing Newline Regression Fix ===\n');
  
  const service = new NotesService();
  await service.initialize();
  
  // Create a test note
  console.log('1. Creating test note...');
  const testNote = await service.createNoteWithSlug('Newline Test', 'newline-test', 
    'This is the original content.\n\nWith multiple paragraphs.\n\nEnd of content.');
  
  console.log(`Created note at: ${testNote.path}`);
  
  // Read the content
  let { content } = await service.readNote(testNote.path);
  console.log('\n2. Initial content:');
  console.log(JSON.stringify(content));
  console.log(`Content starts with: ${JSON.stringify(content.substring(0, 50))}`);
  
  const originalLineCount = content.split('\n').length;
  console.log(`Original line count: ${originalLineCount}`);
  
  // Update the note multiple times with the same content
  console.log('\n3. Updating note 5 times with same content...');
  for (let i = 1; i <= 5; i++) {
    await service.updateNote(testNote.path, content);
    const updated = await service.readNote(testNote.path);
    content = updated.content;
    
    const newLineCount = content.split('\n').length;
    const startsWithNewlines = content.match(/^\n*/)[0].length;
    
    console.log(`  Update ${i}: Line count: ${newLineCount}, Starts with ${startsWithNewlines} newlines`);
    console.log(`  Content preview: ${JSON.stringify(content.substring(0, 30))}...`);
    
    if (newLineCount !== originalLineCount) {
      console.log(`❌ ERROR: Line count changed from ${originalLineCount} to ${newLineCount}`);
      return;
    }
  }
  
  console.log('\n✅ SUCCESS: No newlines were added to the content during multiple saves!');
  
  // Clean up
  console.log('\n4. Cleaning up test note...');
  await service.deleteNote(testNote.path);
  console.log('Test complete.');
}

testNewlineRegression().catch(console.error);
