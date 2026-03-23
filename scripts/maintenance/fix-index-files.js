const IndexManager = require('./src/indexManager');
const fs = require('fs');

async function fixIndexFiles() {
  console.log('=== FIXING INDEX FILES ON DISK ===');
  
  console.log('\n1. Before fix - checking disk files:');
  const backLinksFile = JSON.parse(fs.readFileSync('data/indexes/back_links.json', 'utf8'));
  console.log('Target in back_links.json:', backLinksFile.target);
  
  console.log('\n2. Creating fresh IndexManager and rebuilding...');
  const indexManager = new IndexManager();
  
  // Force a complete rebuild from scratch
  console.log('Rebuilding all indexes from source files...');
  await indexManager.rebuildIndexes();
  
  console.log('\n3. After rebuild - in memory state:');
  console.log('Target backlinks in memory:', indexManager.backLinks.target);
  console.log('Target linkStats:', indexManager.getLinkStats().target);
  
  console.log('\n4. Saving corrected indexes to disk...');
  await indexManager.saveIndexes();
  
  console.log('\n5. Verifying disk files are fixed:');
  const fixedBackLinksFile = JSON.parse(fs.readFileSync('data/indexes/back_links.json', 'utf8'));
  console.log('Target in fixed back_links.json:', fixedBackLinksFile.target);
  
  console.log('\n6. Testing fresh load from disk:');
  const testManager = new IndexManager();
  await testManager.loadIndexes();
  console.log('Target backlinks after fresh load:', testManager.backLinks.target);
  console.log('Target linkStats after fresh load:', testManager.getLinkStats().target);
  
  console.log('\n✅ INDEX FILES FIXED!');
}

fixIndexFiles().catch(console.error);
