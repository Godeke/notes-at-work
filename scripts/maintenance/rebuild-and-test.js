const IndexManager = require('./src/indexManager');

async function rebuildAndTest() {
  console.log('=== Rebuild and Test ===');
  
  const indexManager = new IndexManager();
  
  console.log('\n--- BEFORE rebuild ---');
  await indexManager.loadIndexes();
  const statsBefore = indexManager.getLinkStats();
  console.log('Target before rebuild:', JSON.stringify(statsBefore.target, null, 2));
  
  console.log('\n--- REBUILDING ---');
  await indexManager.rebuildIndexes();
  
  console.log('\n--- AFTER rebuild ---');
  const statsAfter = indexManager.getLinkStats();
  console.log('Target after rebuild:', JSON.stringify(statsAfter.target, null, 2));
  
  console.log('\n--- Saving indexes ---');
  await indexManager.saveIndexes();
  
  console.log('\n--- Checking saved file ---');
  const fs = require('fs');
  const backLinksFile = JSON.parse(fs.readFileSync('data/indexes/back_links.json', 'utf8'));
  console.log('back_links.json target after save:', backLinksFile.target);
  
  return statsAfter;
}

rebuildAndTest().catch(console.error);
