const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

async function setupBacklinkTest() {
  console.log('=== Setting Up Backlink Test Data ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  console.log('1. Creating test data with backlinks to target note...');
  
  // Update notes to create backlinks to 'target'
  await service.updateNote('data/notes/new-note.md', `
This is a note that references [[target]] for important information.

Some other content here.

[[second-note]]
`);

  await service.updateNote('data/notes/second-note.md', `
This is a second note that also references [[target]].

https://google.com

[[new-note]]

[[third-note]]
`);

  await service.updateNote('data/notes/third-note.md', `
Third note content with reference to [[target]] here.

[[new-note]]
`);

  console.log('2. Verifying backlinks setup...');
  const result = await service.listNotes();
  const targetStats = result.linkStats['target'];
  
  console.log('   Target note backlinks:');
  console.log('     Inbound count:', targetStats?.inbound);
  console.log('     Inbound from:', targetStats?.inboundFrom);
  
  if (targetStats?.inbound === 3) {
    console.log('✅ Backlink test data setup successfully!');
    console.log('   Target note now has 3 backlinks from: ' + targetStats.inboundFrom.join(', '));
  } else {
    console.log('❌ Backlink setup failed. Expected 3 backlinks, got:', targetStats?.inbound);
  }
  
  console.log('\n3. All link stats:');
  Object.entries(result.linkStats).forEach(([slug, stats]) => {
    console.log(`   ${slug}: inbound=${stats.inbound} from [${stats.inboundFrom.join(',')}], outbound=${stats.outbound} to [${stats.outboundTo.join(',')}]`);
  });
  
  console.log('\n=== Setup Complete ===');
}

setupBacklinkTest().catch(error => {
  console.error('❌ SETUP FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
