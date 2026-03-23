const NotesService = require('../src/notesService');
const path = require('path');

async function simpleTest() {
  console.log('=== Simple Fast Backlinks Test ===');
  
  try {
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    console.log('1. Initializing service...');
    await service.initialize();
    
    console.log('2. Getting link stats...');
    const stats = service.indexManager.getLinkStats();
    
    console.log('3. Checking for pages with both old and new backlinks data...');
    const pages = Object.keys(stats);
    console.log('  Total pages:', pages.length);
    
    if (pages.length > 0) {
      const firstPage = pages[0];
      const pageStats = stats[firstPage];
      console.log(`  Sample page "${firstPage}":`);
      console.log('    Old inbound:', pageStats.inbound, 'from:', pageStats.inboundFrom);
      console.log('    New inbound:', pageStats.fastInbound, 'from:', pageStats.fastInboundFrom);
      console.log('    Old outbound:', pageStats.outbound, 'to:', pageStats.outboundTo);
      console.log('    New outbound:', pageStats.fastOutbound, 'to:', pageStats.fastOutboundTo);
    }
    
    console.log('4. Testing fast-only stats...');
    const fastStats = service.indexManager.getFastLinkStats();
    console.log('  Fast stats keys:', Object.keys(fastStats).length);
    
    console.log('✅ Simple test completed successfully!');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  }
}

simpleTest();
