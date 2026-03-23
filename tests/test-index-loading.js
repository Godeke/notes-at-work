/**
 * Debug the index loading process
 */

const IndexManager = require('../src/indexManager');
const path = require('path');

async function debugIndexLoading() {
  console.log('=== Debug Index Loading ===');
  
  const indexManager = new IndexManager({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes')
  });
  
  console.log('1. Before loadIndexes:');
  console.log('   titleIndex keys:', Object.keys(indexManager.titleIndex));
  console.log('   linkGraph.outbound keys:', Object.keys(indexManager.linkGraph.outbound));
  
  console.log('\n2. Calling loadIndexes...');
  await indexManager.loadIndexes();
  
  console.log('   After loadIndexes:');
  console.log('   titleIndex keys:', Object.keys(indexManager.titleIndex));
  console.log('   titleIndex contents:', JSON.stringify(indexManager.titleIndex, null, 2));
  console.log('   linkGraph.outbound keys:', Object.keys(indexManager.linkGraph.outbound));
  console.log('   linkGraph.inbound keys:', Object.keys(indexManager.linkGraph.inbound));
  
  console.log('\n3. Checking individual linkGraph entries:');
  ['new-note', 'second-note', 'target', 'third-note'].forEach(slug => {
    console.log(`   ${slug}:`);
    console.log(`     outbound: ${JSON.stringify(indexManager.linkGraph.outbound[slug])}`);
    console.log(`     inbound: ${JSON.stringify(indexManager.linkGraph.inbound[slug])}`);
  });
  
  console.log('\n4. Testing getLinkStats:');
  const linkStats = indexManager.getLinkStats();
  console.log('   linkStats keys:', Object.keys(linkStats));
  Object.keys(linkStats).forEach(slug => {
    const stats = linkStats[slug];
    console.log(`   ${slug}: inbound=[${(stats.inboundFrom || []).join(',')}], outbound=[${(stats.outboundTo || []).join(',')}]`);
  });
  
  console.log('\n=== Debug Complete ===');
}

debugIndexLoading().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
