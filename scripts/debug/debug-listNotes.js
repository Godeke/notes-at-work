const NotesService = require('./src/notesService');
const path = require('path');

async function debugListNotes() {
  console.log('=== Debugging listNotes Method ===');
  
  try {
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    await service.initialize();
    console.log('Service initialized');
    
    console.log('\\n1. Checking titleIndex directly...');
    console.log(`titleIndex: ${JSON.stringify(service.indexManager.titleIndex, null, 2)}`);
    
    console.log('\\n2. Building notes array step by step...');
    const titleEntries = Object.entries(service.indexManager.titleIndex);
    console.log(`titleEntries: ${JSON.stringify(titleEntries)}`);
    
    const notes = titleEntries.map(([slug, relPath]) => {
      console.log(`  mapping: ${slug} -> ${relPath}`);
      return { slug, path: relPath };
    });
    console.log(`mapped notes: ${JSON.stringify(notes, null, 2)}`);
    
    console.log('\\n3. Getting linkStats...');
    const linkStats = service.indexManager.getLinkStats();
    console.log(`linkStats type: ${typeof linkStats}`);
    console.log(`linkStats keys: [${Object.keys(linkStats).join(', ')}]`);
    
    console.log('\\n4. Building final result...');
    const result = {
      notes,
      linkStats
    };
    console.log(`final result: ${JSON.stringify(result, null, 2)}`);
    
    console.log('\\n5. Calling actual listNotes method...');
    const actualResult = service.listNotes();
    console.log(`actual result: ${JSON.stringify(actualResult, null, 2)}`);
    
  } catch (error) {
    console.error('❌ Debug failed:', error.message);
    console.error(error.stack);
  }
}

debugListNotes();
