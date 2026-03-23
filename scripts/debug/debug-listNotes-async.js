const NotesService = require('./src/notesService');
const path = require('path');

async function debugListNotesAsync() {
  console.log('=== Testing Async listNotes ===');
  
  try {
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    await service.initialize();
    console.log('Service initialized');
    
    console.log('\\n1. Calling listNotes with await...');
    const result = await service.listNotes();
    console.log(`Result type: ${typeof result}`);
    console.log(`Result: ${JSON.stringify(result, null, 2)}`);
    
    if (result && result.notes) {
      console.log(`\\n2. Found ${result.notes.length} notes`);
      result.notes.forEach(note => {
        const slug = note.path.split('/').pop().replace(/\\.md$/, '');
        const stats = result.linkStats[slug];
        console.log(`   ${slug}: ${stats ? stats.inbound : 0} backlinks`);
      });
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  }
}

debugListNotesAsync();
