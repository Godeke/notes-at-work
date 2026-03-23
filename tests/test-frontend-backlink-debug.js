/**
 * Debug script to test frontend backlink behavior
 * Simulates the exact scenario from the screenshots
 */

const NotesService = require('../src/notesService');
const path = require('path');

async function debugFrontendBacklinks() {
  console.log('=== Debug Frontend Backlinks Issue ===');
  
  // Use actual data directory (same as frontend)
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  console.log('1. Loading current link stats...');
  const initial = await service.listNotes();
  console.log('   Link stats keys:', Object.keys(initial.linkStats));
  
  // Check third-note specifically
  const thirdNoteStats = initial.linkStats['third-note'];
  console.log('   third-note outbound:', thirdNoteStats?.outboundTo);
  console.log('   third-note inbound:', thirdNoteStats?.inboundFrom);
  
  // Check new-note specifically  
  const newNoteStats = initial.linkStats['new-note'];
  console.log('   new-note outbound:', newNoteStats?.outboundTo);
  console.log('   new-note inbound:', newNoteStats?.inboundFrom);
  console.log('   new-note inbound count:', newNoteStats?.inbound);
  
  console.log('\n2. Simulating typing in third-note...');
  const thirdNotePath = 'data/notes/third-note.md';
  const thirdNoteContent = await service.readNote(thirdNotePath);
  console.log('   Current content length:', thirdNoteContent.content.length);
  
  // Simulate typing a single character (like in the screenshot)
  const modifiedContent = thirdNoteContent.content + ' ';
  console.log('   Modified content length:', modifiedContent.length);
  
  console.log('\n3. Simulating save...');
  const saveResult = await service.updateNote(thirdNotePath, modifiedContent);
  console.log('   Save result has linkStats:', !!saveResult.linkStats);
  
  if (saveResult.linkStats) {
    const afterSaveNewNoteStats = saveResult.linkStats['new-note'];
    console.log('   After save - new-note inbound:', afterSaveNewNoteStats?.inboundFrom);
    console.log('   After save - new-note inbound count:', afterSaveNewNoteStats?.inbound);
    
    const afterSaveThirdNoteStats = saveResult.linkStats['third-note'];
    console.log('   After save - third-note outbound:', afterSaveThirdNoteStats?.outboundTo);
  }
  
  console.log('\n4. Re-loading to double-check...');
  const reloaded = await service.listNotes();
  const reloadedNewNoteStats = reloaded.linkStats['new-note'];
  console.log('   Reloaded - new-note inbound:', reloadedNewNoteStats?.inboundFrom);
  console.log('   Reloaded - new-note inbound count:', reloadedNewNoteStats?.inbound);
  
  console.log('\n5. Testing frontend refresh logic...');
  // Simulate what the frontend does
  console.log('   Frontend would call refreshBacklinksPanel() with:');
  console.log('   - currentPath: data/notes/new-note.md');
  console.log('   - currentSlug: new-note');
  console.log('   - linkStats:', JSON.stringify(reloaded.linkStats, null, 2));
  
  // Check if there's a mismatch in slug/path mapping
  const notes = reloaded.notes;
  const slugToPath = {};
  notes.forEach(n => {
    slugToPath[n.slug] = n.path;
  });
  
  console.log('\n6. Slug to path mapping:');
  Object.entries(slugToPath).forEach(([slug, path]) => {
    console.log(`   ${slug} -> ${path}`);
  });
  
  const inboundSlugs = reloadedNewNoteStats?.inboundFrom || [];
  console.log('\n7. Checking inbound slug to path resolution:');
  inboundSlugs.forEach(slug => {
    const resolvedPath = slugToPath[slug];
    console.log(`   ${slug} -> ${resolvedPath} (${resolvedPath ? 'OK' : 'MISSING'})`);
  });
  
  console.log('\n=== Debug Complete ===');
}

debugFrontendBacklinks().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
