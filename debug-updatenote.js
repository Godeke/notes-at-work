const NotesService = require('./src/notesService');
const fs = require('fs');

async function debugUpdateNote() {
  console.log('=== DEBUG: updateNote Corruption ===');
  
  const service = new NotesService();
  await service.initialize();
  
  console.log('\n1. Initial state after initialize:');
  const initialStats = service.indexManager.getLinkStats();
  console.log('Target initial:', initialStats.target);
  
  console.log('\n2. Reading target file content...');
  const targetContent = fs.readFileSync('data/notes/target.md', 'utf8');
  console.log('Target content preview:', targetContent.substring(0, 100) + '...');
  
  console.log('\n3. Before updateNote call:');
  console.log('Target backlinks:', service.indexManager.backLinks.target);
  console.log('Target linkStats:', service.indexManager.getLinkStats().target);
  
  console.log('\n4. Calling updateNote (this is what autosave does)...');
  const result = await service.updateNote('data/notes/target.md', targetContent);
  
  console.log('\n5. After updateNote:');
  console.log('Target backlinks:', service.indexManager.backLinks.target);
  console.log('Target linkStats from result:', result.linkStats.target);
  console.log('Target linkStats from manager:', service.indexManager.getLinkStats().target);
  
  console.log('\n6. All backlinks after updateNote:');
  console.log(JSON.stringify(service.indexManager.backLinks, null, 2));
  
  console.log('\n=== CORRUPTION REPRODUCED ===');
}

debugUpdateNote().catch(console.error);
