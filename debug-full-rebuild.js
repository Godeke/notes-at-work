const IndexManager = require('./src/indexManager');

async function debugFullRebuild() {
  console.log('=== Debug Full Rebuild Process ===');
  
  const indexManager = new IndexManager();
  
  console.log('\n--- BEFORE rebuildIndexes ---');
  console.log('Initial state:');
  console.log('  forwardLinks keys:', Object.keys(indexManager.forwardLinks || {}));
  console.log('  backLinks keys:', Object.keys(indexManager.backLinks || {}));
  
  console.log('\n--- CALLING rebuildIndexes ---');
  await indexManager.rebuildIndexes();
  
  console.log('\n--- AFTER rebuildIndexes ---');
  console.log('Final forwardLinks:', indexManager.forwardLinks);
  console.log('Final backLinks:', indexManager.backLinks);
  console.log('Final linkStats for target:', indexManager.getLinkStats().target);
  
  console.log('\n--- CALLING saveIndexes ---');
  await indexManager.saveIndexes();
  
  console.log('\n--- AFTER saveIndexes ---');
  console.log('linkStats for target after save:', indexManager.getLinkStats().target);
  
  // Check the saved files
  console.log('\n--- CHECKING SAVED FILES ---');
  const fs = require('fs');
  const backLinksFile = JSON.parse(fs.readFileSync('data/indexes/back_links.json', 'utf8'));
  console.log('back_links.json target:', backLinksFile.target);
  
  return indexManager;
}

debugFullRebuild().catch(console.error);
