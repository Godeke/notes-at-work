const NotesService = require('../src/notesService');
const fs = require('fs').promises;

async function testTargetSave() {
  console.log('=== Testing Target Save Issue ===');
  
  const service = new NotesService();
  await service.initialize();
  
  // Check state before save
  console.log('\n=== BEFORE SAVE ===');
  const linkStatsBefore = service.indexManager.getLinkStats();
  console.log('Target before save:', JSON.stringify(linkStatsBefore.target, null, 2));
  
  // Read current target content
  const targetContent = await fs.readFile('data/notes/target.md', 'utf8');
  console.log('Target content length:', targetContent.length);
  
  // Simulate the save that happens during auto-save
  console.log('\n=== PERFORMING SAVE ===');
  const saveResult = await service.updateNote('data/notes/target.md', targetContent);
  
  // Check state after save
  console.log('\n=== AFTER SAVE ===');
  const linkStatsAfter = service.indexManager.getLinkStats();
  console.log('Target after save:', JSON.stringify(linkStatsAfter.target, null, 2));
  
  console.log('\n=== SAVE RESULT ===');
  console.log('Save result target:', JSON.stringify(saveResult.linkStats.target, null, 2));
  
  // Check what happened to other notes
  console.log('\n=== OTHER NOTES STATUS ===');
  ['new-note', 'second-note', 'third-note'].forEach(slug => {
    const stats = linkStatsAfter[slug];
    if (stats) {
      console.log(`${slug}: outbound to target = ${stats.outboundTo?.includes('target') ? 'YES' : 'NO'}`);
    }
  });
  
  // Check the physical files
  console.log('\n=== CHECKING INDEX FILES ===');
  const backLinksFile = await fs.readFile('data/indexes/back_links.json', 'utf8');
  const backLinks = JSON.parse(backLinksFile);
  console.log('back_links.json target:', JSON.stringify(backLinks.target, null, 2));
}

testTargetSave().catch(console.error);
