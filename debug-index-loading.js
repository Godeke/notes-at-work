const IndexManager = require('./src/indexManager');
const path = require('path');

async function debugIndexLoading() {
  console.log('=== Debug Index Loading ===');
  
  const indexManager = new IndexManager({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes')
  });
  
  console.log('1. Before loadIndexes()...');
  console.log('   titleIndex:', indexManager.titleIndex);
  console.log('   linkGraph:', indexManager.linkGraph);
  
  console.log('\n2. Loading indexes...');
  await indexManager.loadIndexes();
  
  console.log('   After loadIndexes:');
  console.log('   titleIndex:', indexManager.titleIndex);
  console.log('   linkGraph:', indexManager.linkGraph);
  
  console.log('\n3. Manually reading title index file...');
  const fs = require('fs').promises;
  const titleIndexFile = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  console.log('   File contents:', titleIndexFile);
  
  const linkGraphFile = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'link_graph.json'), 'utf8');
  console.log('   Link graph file contents:', linkGraphFile.substring(0, 200) + '...');
  
  console.log('\n=== Debug Complete ===');
}

debugIndexLoading().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
