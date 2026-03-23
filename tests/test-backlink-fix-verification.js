const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

async function testBacklinkFixVerification() {
  console.log('=== Testing Backlink Fix Verification ===');
  
  // Create temporary test directories
  const base = path.join(process.cwd(), 'tmp-backlink-fix-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    // Create test service
    const service = new NotesService({
      notes_directory: notes,
      indexes_directory: indexes,
      attachments_directory: path.join(base, 'attachments')
    });
    
    console.log('1. Creating initial note structure...');
    // Create a network of linked notes
    const noteA = await service.createNoteWithSlug('Target Note', 'target', 'This note is linked to by others.');
    const noteB = await service.createNoteWithSlug('Linker One', 'linker-1', 'Links to [[target]] for reference.');
    const noteC = await service.createNoteWithSlug('Linker Two', 'linker-2', 'Also links to [[target]] here.');
    
    console.log('2. Verifying initial state...');
    let linkStats = service.getLinkStats();
    console.log('   target inbound:', linkStats['target']?.inbound, 'from:', linkStats['target']?.inboundFrom);
    
    if (linkStats['target']?.inbound !== 2) {
      throw new Error('Initial setup failed - target should have 2 inbound links');
    }
    
    console.log('3. Simulating app restart with corrupted link graph...');
    // Corrupt the link graph to simulate the issue
    await fs.writeFile(path.join(indexes, 'link_graph.json'), JSON.stringify({outbound:{},inbound:{}}, null, 2));
    
    console.log('4. Creating fresh service instance (simulating app restart)...');
    const freshService = new NotesService({
      notes_directory: notes,
      indexes_directory: indexes,
      attachments_directory: path.join(base, 'attachments')
    });
    
    console.log('5. Initializing service (should repair link graph)...');
    await freshService.initialize();
    
    console.log('6. Verifying link graph was repaired...');
    const repairedStats = freshService.getLinkStats();
    console.log('   target inbound after repair:', repairedStats['target']?.inbound, 'from:', repairedStats['target']?.inboundFrom);
    
    if (repairedStats['target']?.inbound !== 2) {
      throw new Error('Link graph repair failed - target should still have 2 inbound links');
    }
    
    console.log('7. Testing note editing preserves backlinks...');
    // Edit the target note (the one being linked TO)
    const result = await freshService.updateNote('data/notes/target.md', 'This note is linked to by others. Updated content!');
    
    console.log('8. Verifying backlinks preserved after edit...');
    const editedStats = result.linkStats;
    console.log('   target inbound after edit:', editedStats['target']?.inbound, 'from:', editedStats['target']?.inboundFrom);
    
    if (editedStats['target']?.inbound !== 2) {
      throw new Error('Backlinks lost after editing - target should still have 2 inbound links');
    }
    
    console.log('9. Testing multiple edits...');
    for (let i = 0; i < 3; i++) {
      const editResult = await freshService.updateNote('data/notes/target.md', `Updated content ${i + 1} times!`);
      const stats = editResult.linkStats;
      console.log(`   Edit ${i + 1}: target inbound:`, stats['target']?.inbound);
      
      if (stats['target']?.inbound !== 2) {
        throw new Error(`Backlinks lost after edit ${i + 1}`);
      }
    }
    
    console.log('✅ ALL TESTS PASSED - Backlink issue appears to be fixed!');
    
  } finally {
    // Clean up
    try { 
      await fs.rm(base, { recursive: true, force: true }); 
      console.log('Cleanup completed.');
    } catch(e) {
      console.log('Cleanup failed:', e.message);
    }
  }
}

testBacklinkFixVerification().catch(console.error);
