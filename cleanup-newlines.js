const NotesService = require('./src/notesService');
const path = require('path');

async function cleanupExistingNotes() {
  console.log('=== Cleaning up existing notes with extra newlines ===\n');
  
  const service = new NotesService();
  await service.initialize();
  
  const { notes } = await service.listNotes();
  
  for (const note of notes) {
    console.log(`Processing: ${note.slug}`);
    
    const { content } = await service.readNote(note.path);
    
    // Count leading newlines
    const leadingNewlines = content.match(/^\n*/)[0];
    
    if (leadingNewlines.length > 1) {
      console.log(`  Found ${leadingNewlines.length} leading newlines, cleaning up...`);
      
      // Remove extra leading newlines, keep at most one
      const cleanedContent = content.replace(/^\n+/, '\n');
      
      await service.updateNote(note.path, cleanedContent);
      console.log(`  ✅ Cleaned up ${note.slug}`);
    } else {
      console.log(`  ✅ ${note.slug} is already clean (${leadingNewlines.length} leading newlines)`);
    }
  }
  
  console.log('\nCleanup complete!');
}

cleanupExistingNotes().catch(console.error);
