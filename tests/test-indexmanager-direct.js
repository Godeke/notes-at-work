const IndexManager = require('../src/indexManager');

async function testIndexManager() {
  console.log('=== Testing IndexManager directly ===');
  
  const indexManager = new IndexManager();
  
  console.log('IndexManager created');
  console.log('Initial linkStats keys:', Object.keys(indexManager.getLinkStats()));
  
  // Try to load data directly
  console.log('\n=== Testing direct data loading ===');
  
  // Check if index files exist
  const fs = require('fs');
  const indexFiles = [
    'data/indexes/content_index.json',
    'data/indexes/link_graph.json', 
    'data/indexes/title_index.json'
  ];
  
  indexFiles.forEach(file => {
    const exists = fs.existsSync(file);
    console.log(`${file}: ${exists ? 'EXISTS' : 'MISSING'}`);
    if (exists) {
      try {
        const content = JSON.parse(fs.readFileSync(file, 'utf8'));
        console.log(`  ${file} has ${Object.keys(content).length} entries`);
      } catch (e) {
        console.log(`  ${file} READ ERROR: ${e.message}`);
      }
    }
  });
  
  // Test rebuild
  console.log('\n=== Testing rebuild ===');
  try {
    await indexManager.rebuildIndexes();
    console.log('Rebuild completed');
    const linkStatsAfterRebuild = indexManager.getLinkStats();
    console.log('LinkStats after rebuild:', Object.keys(linkStatsAfterRebuild));
    
    if (linkStatsAfterRebuild.target) {
      console.log(`Target after rebuild: inbound=${linkStatsAfterRebuild.target.inbound}, inboundFrom=[${linkStatsAfterRebuild.target.inboundFrom.join(',')}]`);
    } else {
      console.log('ERROR: Target still missing after rebuild');
    }
  } catch (error) {
    console.error('Rebuild error:', error);
  }
}

testIndexManager();
