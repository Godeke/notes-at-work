const NotesService = require('./src/notesService');
const path = require('path');
const fs = require('fs').promises;

async function debugServiceInitialization() {
  console.log('=== Debug Service Initialization ===');
  
  console.log('1. Reading title index file before service creation...');
  const beforeService = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  console.log('   File contents:', beforeService);
  
  console.log('\n2. Creating NotesService...');
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  console.log('   Service created, titleIndex keys:', Object.keys(service.indexManager.titleIndex));
  
  console.log('\n3. Reading title index file after service creation...');
  const afterServiceCreation = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  console.log('   File contents:', afterServiceCreation);
  
  console.log('\n4. Calling service.initialize()...');
  await service.initialize();
  
  console.log('   After initialize, titleIndex keys:', Object.keys(service.indexManager.titleIndex));
  console.log('   After initialize, titleIndex:', service.indexManager.titleIndex);
  
  console.log('\n5. Reading title index file after initialize...');
  const afterInitialize = await fs.readFile(path.join(process.cwd(), 'data', 'indexes', 'title_index.json'), 'utf8');
  console.log('   File contents:', afterInitialize);
  
  console.log('\n6. Testing listNotes()...');
  const listResult = await service.listNotes();
  console.log('   Notes returned:', listResult.notes.length);
  console.log('   Notes:', listResult.notes);
  console.log('   LinkStats keys:', Object.keys(listResult.linkStats));
  
  console.log('\n=== Debug Complete ===');
}

debugServiceInitialization().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
