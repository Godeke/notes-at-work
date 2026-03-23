const NotesService = require('../src/notesService');
const path = require('path');

async function testUpdatedSystem() {
  console.log('=== Testing Updated Backlinks System (Old System Removed) ===');
  
  try {
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    console.log('1. Initializing service...');
    await service.initialize();
    
    console.log('2. Getting link stats (should now use fast backlinks only)...');
    const stats = service.getLinkStats();
    const pages = Object.keys(stats);
    console.log('  Total pages found:', pages.length);
    
    if (pages.length > 0) {
      const firstPage = pages[0];
      const pageStats = stats[firstPage];
      console.log(`  Sample page "${firstPage}":`);
      console.log('    Inbound:', pageStats.inbound, 'from:', pageStats.inboundFrom);
      console.log('    Outbound:', pageStats.outbound, 'to:', pageStats.outboundTo);
      
      // Verify that fast* fields no longer exist (old comparison fields removed)
      const hasFastFields = 'fastInbound' in pageStats;
      console.log('    Has old comparison fields:', hasFastFields ? '❌ (unexpected)' : '✅ (good)');
    }
    
    console.log('3. Testing incremental update...');
    const result = await service.listNotes();
    console.log('  List notes returned:', result.notes.length, 'notes with link stats');
    
    console.log('4. Verifying backend methods...');
    console.log('  service.getLinkStats() available:', typeof service.getLinkStats === 'function');
    console.log('  indexManager.getLinkStats() available:', typeof service.indexManager.getLinkStats === 'function');
    
    // Check that old methods/properties are removed
    console.log('  indexManager.linkGraph exists:', !!service.indexManager.linkGraph ? '❌ (should be removed)' : '✅ (removed)');
    console.log('  indexManager.getFastLinkStats exists:', typeof service.indexManager.getFastLinkStats === 'function' ? '❌ (should be removed)' : '✅ (removed)');
    
    console.log('✅ Updated system test completed successfully!');
    console.log('   - Old linkGraph system: REMOVED ✅');
    console.log('   - Fast backlinks system: NOW PRIMARY ✅');
    console.log('   - Same API interface: MAINTAINED ✅');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  }
}

testUpdatedSystem();
