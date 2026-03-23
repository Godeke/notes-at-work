const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

async function testFastBacklinks() {
  console.log('=== Testing New Fast Backlinks System ===');
  
  // Create a temporary test environment
  const base = path.join(process.cwd(), 'tmp-fast-backlinks-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    // Create test notes
    await fs.writeFile(path.join(notes, 'page-a.md'), '---\ntitle: Page A\n---\nContent of page A');
    await fs.writeFile(path.join(notes, 'page-b.md'), '---\ntitle: Page B\n---\nThis links to [[page-a]] and [[page-c]]');
    await fs.writeFile(path.join(notes, 'page-c.md'), '---\ntitle: Page C\n---\nThis also links to [[page-a]]');
    
    const service = new NotesService({
      notes_directory: notes,
      indexes_directory: indexes,
      attachments_directory: path.join(base, 'attachments')
    });
    
    console.log('1. Building initial indexes...');
    await service.rebuildIndexes();
    
    console.log('2. Checking initial state...');
    const linkStats = service.indexManager.getLinkStats();
    
    // Check page-a backlinks (should have 2 backlinks from page-b and page-c)
    console.log('\\nPage A backlinks:');
    console.log('  Old system - inbound:', linkStats['page-a'].inbound, 'from:', linkStats['page-a'].inboundFrom);
    console.log('  New system - inbound:', linkStats['page-a'].fastInbound, 'from:', linkStats['page-a'].fastInboundFrom);
    
    // Check page-b forward links (should link to page-a and page-c)
    console.log('\\nPage B forward links:');
    console.log('  Old system - outbound:', linkStats['page-b'].outbound, 'to:', linkStats['page-b'].outboundTo);
    console.log('  New system - outbound:', linkStats['page-b'].fastOutbound, 'to:', linkStats['page-b'].fastOutboundTo);
    
    console.log('\\n3. Testing link modification...');
    // Modify page-b to remove link to page-c and add link to page-d (new page)
    await service.updateNote('page-b.md', 'This now links to [[page-a]] and [[page-d]] but not page-c anymore');
    
    const updatedStats = service.indexManager.getLinkStats();
    
    console.log('\\nAfter modification:');
    console.log('Page A backlinks:');
    console.log('  Old system - inbound:', updatedStats['page-a'].inbound, 'from:', updatedStats['page-a'].inboundFrom);
    console.log('  New system - inbound:', updatedStats['page-a'].fastInbound, 'from:', updatedStats['page-a'].fastInboundFrom);
    
    console.log('\\nPage B forward links:');
    console.log('  Old system - outbound:', updatedStats['page-b'].outbound, 'to:', updatedStats['page-b'].outboundTo);
    console.log('  New system - outbound:', updatedStats['page-b'].fastOutbound, 'to:', updatedStats['page-b'].fastOutboundTo);
    
    console.log('\\nPage C backlinks (should now be 0):');
    console.log('  Old system - inbound:', updatedStats['page-c']?.inbound || 0, 'from:', updatedStats['page-c']?.inboundFrom || []);
    console.log('  New system - inbound:', updatedStats['page-c']?.fastInbound || 0, 'from:', updatedStats['page-c']?.fastInboundFrom || []);
    
    console.log('\\nPage D backlinks (new page referenced):');
    console.log('  Old system - inbound:', updatedStats['page-d']?.inbound || 0, 'from:', updatedStats['page-d']?.inboundFrom || []);
    console.log('  New system - inbound:', updatedStats['page-d']?.fastInbound || 0, 'from:', updatedStats['page-d']?.fastInboundFrom || []);
    
    console.log('\\n4. Comparing systems for consistency...');
    const allPages = new Set([
      ...Object.keys(service.indexManager.linkGraph.outbound || {}),
      ...Object.keys(service.indexManager.linkGraph.inbound || {}),
      ...Object.keys(service.indexManager.forwardLinks || {}),
      ...Object.keys(service.indexManager.backLinks || {})
    ]);
    
    let allMatched = true;
    for (const page of allPages) {
      const oldOut = updatedStats[page]?.outboundTo || [];
      const newOut = updatedStats[page]?.fastOutboundTo || [];
      const oldIn = updatedStats[page]?.inboundFrom || [];
      const newIn = updatedStats[page]?.fastInboundFrom || [];
      
      const outMatches = JSON.stringify(oldOut.sort()) === JSON.stringify(newOut.sort());
      const inMatches = JSON.stringify(oldIn.sort()) === JSON.stringify(newIn.sort());
      
      if (!outMatches || !inMatches) {
        allMatched = false;
        console.log(`  ❌ ${page}: Mismatch detected`);
        if (!outMatches) {
          console.log(`    Outbound - Old: [${oldOut.join(', ')}] vs New: [${newOut.join(', ')}]`);
        }
        if (!inMatches) {
          console.log(`    Inbound - Old: [${oldIn.join(', ')}] vs New: [${newIn.join(', ')}]`);
        }
      } else {
        console.log(`  ✅ ${page}: Systems match`);
      }
    }
    
    if (allMatched) {
      console.log('\\n✅ SUCCESS: Both systems produce identical results!');
    } else {
      console.log('\\n❌ FAILURE: Systems are inconsistent!');
    }
    
    console.log('\\n5. Testing fast-only access...');
    const fastOnlyStats = service.indexManager.getFastLinkStats();
    console.log('Fast-only stats for page-a:', JSON.stringify(fastOnlyStats['page-a'], null, 2));
    console.log('Fast-only stats for page-b:', JSON.stringify(fastOnlyStats['page-b'], null, 2));
    
  } finally {
    // Clean up
    try { 
      await fs.rm(base, { recursive: true, force: true }); 
      console.log('\\nTest cleanup completed.');
    } catch(e) {
      console.log('Test cleanup failed:', e.message);
    }
  }
}

if (require.main === module) {
  testFastBacklinks().catch(console.error);
}

module.exports = testFastBacklinks;
