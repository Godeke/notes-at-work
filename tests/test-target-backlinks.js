const NotesService = require('../src/notesService');

async function testTargetBacklinks() {
  console.log('=== Testing Target Backlinks ===');
  
  const service = new NotesService();
  
  try {
    // Get current link stats
    const result = await service.listNotes();
    console.log('listNotes result has linkStats:', !!(result.linkStats));
    
    if (result.linkStats) {
      console.log('\n=== Current LinkStats ===');
      Object.keys(result.linkStats).forEach(slug => {
        const stats = result.linkStats[slug];
        console.log(`${slug}: inbound=${stats.inbound}, inboundFrom=[${stats.inboundFrom.join(',')}]`);
      });
      
      console.log('\n=== Target Analysis ===');
      const targetStats = result.linkStats.target;
      if (targetStats) {
        console.log(`Target inbound count: ${targetStats.inbound}`);
        console.log(`Target inboundFrom: [${targetStats.inboundFrom.join(',')}]`);
        console.log('Expected: target should have 3 inbound links from: new-note, second-note, third-note');
      } else {
        console.log('ERROR: No stats found for target');
      }
      
      // Check which notes link TO target by examining their outbound links
      console.log('\n=== Outbound Analysis (who links to target) ===');
      Object.keys(result.linkStats).forEach(slug => {
        const stats = result.linkStats[slug];
        if (stats.outboundTo && stats.outboundTo.includes('target')) {
          console.log(`${slug} links TO target (outboundTo contains target)`);
        }
      });
    }
    
    // Test backend link calculation directly
    console.log('\n=== Testing IndexManager directly ===');
    const linkStats = service.indexManager.getLinkStats();
    console.log('IndexManager linkStats keys:', Object.keys(linkStats));
    if (linkStats.target) {
      console.log(`IndexManager target stats: inbound=${linkStats.target.inbound}, inboundFrom=[${linkStats.target.inboundFrom.join(',')}]`);
    }
    
  } catch (error) {
    console.error('Error:', error);
  }
}

testTargetBacklinks();
