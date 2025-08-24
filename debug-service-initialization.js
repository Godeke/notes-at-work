const NotesService = require('./src/notesService');
const path = require('path');

async function debugServiceInitialization() {
  console.log('=== Debugging NotesService Initialization ===');
  
  try {
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    console.log('1. Service created');
    console.log(`   indexManager exists: ${!!service.indexManager}`);
    
    await service.initialize();
    console.log('2. Service initialized');
    
    // Check indexManager state
    console.log('3. Checking indexManager state...');
    console.log(`   titleIndex exists: ${!!service.indexManager.titleIndex}`);
    console.log(`   titleIndex type: ${typeof service.indexManager.titleIndex}`);
    
    if (service.indexManager.titleIndex) {
      const titleKeys = Object.keys(service.indexManager.titleIndex);
      console.log(`   titleIndex keys: [${titleKeys.join(', ')}]`);
    }
    
    console.log(`   contentIndex exists: ${!!service.indexManager.contentIndex}`);
    console.log(`   forwardLinks exists: ${!!service.indexManager.forwardLinks}`);
    console.log(`   backLinks exists: ${!!service.indexManager.backLinks}`);
    
    // Check if indexes have data
    if (service.indexManager.forwardLinks) {
      const forwardKeys = Object.keys(service.indexManager.forwardLinks);
      console.log(`   forwardLinks keys: [${forwardKeys.join(', ')}]`);
    }
    
    if (service.indexManager.backLinks) {
      const backKeys = Object.keys(service.indexManager.backLinks);
      console.log(`   backLinks keys: [${backKeys.join(', ')}]`);
    }
    
    // Try listNotes now
    console.log('\\n4. Testing listNotes...');
    const result = service.listNotes();
    console.log(`   listNotes returned type: ${typeof result}`);
    console.log(`   has notes property: ${!!result.notes}`);
    console.log(`   has linkStats property: ${!!result.linkStats}`);
    
    if (result.notes) {
      console.log(`   notes count: ${result.notes.length}`);
      console.log(`   first few notes: ${JSON.stringify(result.notes.slice(0, 3))}`);
    }
    
    if (result.linkStats) {
      const linkStatsKeys = Object.keys(result.linkStats);
      console.log(`   linkStats count: ${linkStatsKeys.length}`);
      console.log(`   linkStats keys: [${linkStatsKeys.join(', ')}]`);
    }
    
  } catch (error) {
    console.error('❌ Debug failed:', error.message);
    console.error(error.stack);
  }
}

debugServiceInitialization();
