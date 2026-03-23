const path = require('path');
const fs = require('fs');
const NotesService = require('../src/notesService');

async function testDiagnosticLogging() {
  console.log('🔍 Testing with diagnostic logging enabled...\n');
  
  const service = new NotesService();
  await service.initialize('./data');
  
  console.log('📊 Initial state:');
  const initialStats = service.indexManager.getLinkStats();
  console.log('LinkStats for third-note:', JSON.stringify(initialStats['third-note'] || {}, null, 2));
  
  console.log('\n📝 Reading third-note content...');
  const thirdNotePath = 'third-note.md';  // Use relative path for NotesService
  const thirdNoteFullPath = path.join('./data/notes', 'third-note.md');
  const originalContent = fs.readFileSync(thirdNoteFullPath, 'utf8');
  console.log('Original content:', JSON.stringify(originalContent));
  
  console.log('\n💾 Simulating save operation (adding some text)...');
  const modifiedContent = originalContent + '\nAdded some text to trigger save...';
  
  // This should trigger our diagnostic logging
  await service.updateNote(thirdNotePath, modifiedContent);
  
  console.log('\n📊 After save:');
  const afterStats = service.indexManager.getLinkStats();
  console.log('LinkStats for third-note:', JSON.stringify(afterStats['third-note'] || {}, null, 2));
  
  console.log('\n🔍 Full link graph state:');
  const linkGraph = service.indexManager.linkGraph;
  console.log('Outbound links:');
  Object.keys(linkGraph.outbound).forEach(slug => {
    console.log(`  ${slug} -> [${linkGraph.outbound[slug].join(', ')}]`);
  });
  console.log('Inbound links:');
  Object.keys(linkGraph.inbound).forEach(slug => {
    console.log(`  ${slug} <- [${linkGraph.inbound[slug].join(', ')}]`);
  });
  
  // Restore original content
  console.log('\n🔄 Restoring original content...');
  fs.writeFileSync(thirdNoteFullPath, originalContent);
}

testDiagnosticLogging().catch(console.error);
