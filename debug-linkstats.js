const NotesService = require('./src/notesService');
const path = require('path');

async function debugLinkStats() {
  console.log('=== Debug LinkStats Issue ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  console.log('1. Before initialize()...');
  console.log('   titleIndex keys:', Object.keys(service.indexManager.titleIndex));
  console.log('   linkGraph outbound keys:', Object.keys(service.indexManager.linkGraph.outbound));
  console.log('   linkGraph inbound keys:', Object.keys(service.indexManager.linkGraph.inbound));
  
  console.log('\n2. After initialize()...');
  await service.initialize();
  console.log('   titleIndex keys:', Object.keys(service.indexManager.titleIndex));
  console.log('   linkGraph outbound keys:', Object.keys(service.indexManager.linkGraph.outbound));
  console.log('   linkGraph inbound keys:', Object.keys(service.indexManager.linkGraph.inbound));
  
  console.log('\n3. Getting linkStats directly from indexManager...');
  const directStats = service.indexManager.getLinkStats();
  console.log('   Direct linkStats keys:', Object.keys(directStats));
  console.log('   Direct linkStats:', JSON.stringify(directStats, null, 2));
  
  console.log('\n4. Getting linkStats through service...');
  const serviceStats = service.getLinkStats();
  console.log('   Service linkStats keys:', Object.keys(serviceStats));
  console.log('   Service linkStats:', JSON.stringify(serviceStats, null, 2));
  
  console.log('\n5. Getting linkStats through listNotes()...');
  const listResult = await service.listNotes();
  console.log('   listNotes linkStats keys:', Object.keys(listResult.linkStats));
  console.log('   listNotes linkStats:', JSON.stringify(listResult.linkStats, null, 2));
  
  console.log('\n6. Testing what frontend does...');
  // Simulate frontend loadNotes
  const res = await service.listNotes();
  const notes = Array.isArray(res) ? res : (res.notes || []);
  console.log('   Notes count:', notes.length);
  console.log('   Notes:', notes);
  
  if (res.linkStats) {
    console.log('   Frontend linkStats loaded with', Object.keys(res.linkStats).length, 'entries');
    Object.keys(res.linkStats).slice(0, 3).forEach(slug => {
      const stats = res.linkStats[slug];
      console.log(`     ${slug}: inbound=${stats.inbound}, inboundFrom=[${(stats.inboundFrom || []).join(',')}]`);
    });
  } else {
    console.log('   NO linkStats in response!');
  }
  
  console.log('\n=== Debug Complete ===');
}

debugLinkStats().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
