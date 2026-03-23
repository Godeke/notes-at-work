const NotesService = require('../src/notesService');

async function testFreshService() {
  console.log('=== Test Fresh NotesService After Rebuild ===');
  
  // First rebuild the indexes
  console.log('\n--- Rebuilding indexes ---');
  const IndexManager = require('../src/indexManager');
  const tempIndexManager = new IndexManager();
  await tempIndexManager.rebuildIndexes();
  await tempIndexManager.saveIndexes();
  console.log('Indexes rebuilt and saved');
  
  // Now create a fresh NotesService and initialize it
  console.log('\n--- Creating fresh NotesService ---');
  const service = new NotesService();
  await service.initialize();
  
  console.log('\n--- Checking loaded data ---');
  const linkStats = service.indexManager.getLinkStats();
  console.log('Target linkStats:', linkStats.target);
  
  console.log('\n--- Testing save operation ---');
  const fs = require('fs').promises;
  const targetContent = await fs.readFile('data/notes/target.md', 'utf8');
  
  console.log('Target linkStats BEFORE save:', service.indexManager.getLinkStats().target);
  
  const saveResult = await service.updateNote('data/notes/target.md', targetContent);
  
  console.log('Target linkStats AFTER save:', service.indexManager.getLinkStats().target);
  console.log('Save result linkStats:', saveResult.linkStats.target);
  
  return service;
}

testFreshService().catch(console.error);
