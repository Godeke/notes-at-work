const IndexManager = require('./src/indexManager');
const path = require('path');

async function debugInitialization() {
  console.log('=== Debug Initialization ===');
  
  const indexManager = new IndexManager({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes')
  });
  
  console.log('1. Reading title index file before loading...');
  const fs = require('fs').promises;
  const beforeTitle = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  console.log('   File contents:', beforeTitle);
  
  console.log('\n2. Loading indexes...');
  await indexManager.loadIndexes();
  console.log('   Loaded titleIndex keys:', Object.keys(indexManager.titleIndex));
  console.log('   Loaded titleIndex:', indexManager.titleIndex);
  
  console.log('\n3. Reading title index file after loading...');
  const afterLoadTitle = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  console.log('   File contents after load:', afterLoadTitle);
  
  console.log('\n4. Calling saveIndexes()...');
  await indexManager.saveIndexes();
  
  console.log('\n5. Reading title index file after saving...');
  const afterSaveTitle = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  console.log('   File contents after save:', afterSaveTitle);
  
  console.log('\n=== Debug Complete ===');
}

debugInitialization().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
