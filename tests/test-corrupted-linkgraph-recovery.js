const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

async function testCorruptedLinkGraphScenario() {
  console.log('=== Testing Scenario: App starts with corrupted/empty link graph ===');
  
  const base = path.join(process.cwd(), 'tmp-corrupted-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    console.log('1. Creating notes and indexes...');
    // First create a proper setup
    const service1 = new NotesService({
      notes_directory: notes,
      indexes_directory: indexes,
      attachments_directory: path.join(base, 'attachments')
    });
    
    const mainNote = await service1.createNoteWithSlug('Popular Note', 'popular', 'Everyone links to this note.');
    const linkerA = await service1.createNoteWithSlug('First Linker', 'linker-a', 'I link to [[popular]] note.');
    const linkerB = await service1.createNoteWithSlug('Second Linker', 'linker-b', 'I also link to [[popular]].');
    const linkerC = await service1.createNoteWithSlug('Third Linker', 'linker-c', 'Me too: [[popular]]');
    
    console.log('2. Verifying proper link graph...');
    const stats1 = service1.getLinkStats();
    console.log('   popular inbound count:', stats1.popular?.inbound);
    
    console.log('3. Simulating corruption (empty link graph saved to disk)...');
    await fs.writeFile(path.join(indexes, 'link_graph.json'), '{"outbound":{},"inbound":{}}');
    
    console.log('4. Simulating app restart...');
    // Create new service instance to simulate app restart
    const service2 = new NotesService({
      notes_directory: notes,
      indexes_directory: indexes,
      attachments_directory: path.join(base, 'attachments')
    });
    
    console.log('5. Initializing (should trigger repair)...');
    await service2.initialize();
    
    console.log('6. Checking if link graph was repaired...');
    const stats2 = service2.getLinkStats();
    console.log('   popular inbound count after repair:', stats2.popular?.inbound);
    console.log('   popular inbound from:', stats2.popular?.inboundFrom);
    
    if (stats2.popular?.inbound !== 3) {
      throw new Error('❌ REPAIR FAILED: Link graph was not properly restored');
    }
    
    console.log('7. Testing edit operation after repair...');
    const editResult = await service2.updateNote(mainNote.path, 'Everyone links to this note. Now with updates!');
    console.log('   popular inbound count after edit:', editResult.linkStats.popular?.inbound);
    
    if (editResult.linkStats.popular?.inbound !== 3) {
      throw new Error('❌ EDIT FAILED: Backlinks lost after editing');
    }
    
    console.log('8. Verifying link graph persisted to disk...');
    const savedLinkGraph = JSON.parse(await fs.readFile(path.join(indexes, 'link_graph.json'), 'utf8'));
    const savedInboundCount = savedLinkGraph.inbound?.popular?.length || 0;
    console.log('   Saved link graph popular inbound count:', savedInboundCount);
    
    if (savedInboundCount !== 3) {
      throw new Error('❌ PERSISTENCE FAILED: Repaired link graph was not saved properly');
    }
    
    console.log('✅ CORRUPTION RECOVERY TEST PASSED - App can recover from corrupted link graph!');
    
  } finally {
    try { 
      await fs.rm(base, { recursive: true, force: true }); 
      console.log('Cleanup completed.');
    } catch(e) {
      console.log('Cleanup failed:', e.message);
    }
  }
}

testCorruptedLinkGraphScenario().catch(console.error);
