/**
 * Debug the exact loading steps
 */

const fs = require('fs').promises;
const path = require('path');

async function debugLoadSteps() {
  console.log('=== Debug Load Steps ===');
  
  const indexesDir = path.join(process.cwd(), 'data', 'indexes');
  
  console.log('1. Reading title_index.json directly:');
  try {
    const raw = await fs.readFile(path.join(indexesDir, 'title_index.json'), 'utf8');
    console.log('   Raw content:', raw);
    const parsed = JSON.parse(raw);
    console.log('   Parsed keys:', Object.keys(parsed));
    console.log('   Parsed content:', JSON.stringify(parsed, null, 2));
  } catch (e) {
    console.log('   Error reading file:', e.message);
  }
  
  console.log('\n2. Creating IndexManager and loading manually:');
  const IndexManager = require('../src/indexManager');
  const indexManager = new IndexManager({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes')
  });
  
  console.log('   Before reading file - titleIndex keys:', Object.keys(indexManager.titleIndex));
  
  // Manual loading step by step
  try {
    const tit = await fs.readFile(path.join(indexManager.settings.indexes_directory, 'title_index.json'), 'utf8');
    console.log('   Raw tit:', tit);
    indexManager.titleIndex = JSON.parse(tit);
    console.log('   After parsing - titleIndex keys:', Object.keys(indexManager.titleIndex));
  } catch (e) {
    console.log('   Error in manual loading:', e.message);
    indexManager.titleIndex = {};
  }
  
  console.log('\n3. Now load link graph:');
  try {
    const lg = await fs.readFile(path.join(indexManager.settings.indexes_directory, 'link_graph.json'), 'utf8');
    indexManager.linkGraph = JSON.parse(lg);
    console.log('   Link graph loaded - outbound keys:', Object.keys(indexManager.linkGraph.outbound));
  } catch (e) {
    indexManager.linkGraph = { outbound: {}, inbound: {} };
  }
  
  console.log('\n4. Before repairLinkGraph:');
  console.log('   titleIndex keys:', Object.keys(indexManager.titleIndex));
  console.log('   titleIndex:', JSON.stringify(indexManager.titleIndex, null, 2));
  
  await indexManager.repairLinkGraph();
  
  console.log('\n5. After repairLinkGraph:');
  console.log('   titleIndex keys:', Object.keys(indexManager.titleIndex));
  console.log('   titleIndex:', JSON.stringify(indexManager.titleIndex, null, 2));
  
  console.log('\n=== Debug Complete ===');
}

debugLoadSteps().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
