const IndexManager = require('./src/indexManager');

async function debugIndexManagerLoading() {
  console.log('=== Debug IndexManager Loading ===');
  
  const indexManager = new IndexManager();
  
  console.log('\n--- BEFORE loadIndexes ---');
  console.log('forwardLinks keys:', Object.keys(indexManager.forwardLinks || {}));
  console.log('backLinks keys:', Object.keys(indexManager.backLinks || {}));
  
  console.log('\n--- CALLING loadIndexes ---');
  await indexManager.loadIndexes();
  
  console.log('\n--- AFTER loadIndexes ---');
  console.log('forwardLinks keys:', Object.keys(indexManager.forwardLinks || {}));
  console.log('backLinks keys:', Object.keys(indexManager.backLinks || {}));
  console.log('forwardLinks.target:', indexManager.forwardLinks.target);
  console.log('backLinks.target:', indexManager.backLinks.target);
  
  console.log('\n--- getLinkStats() result ---');
  const linkStats = indexManager.getLinkStats();
  console.log('linkStats.target:', JSON.stringify(linkStats.target, null, 2));
  
  console.log('\n--- Raw file contents ---');
  const fs = require('fs');
  const backLinksFile = JSON.parse(fs.readFileSync('data/indexes/back_links.json', 'utf8'));
  console.log('Raw back_links.json target:', backLinksFile.target);
}

debugIndexManagerLoading().catch(console.error);
