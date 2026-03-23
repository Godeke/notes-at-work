const NotesService = require('../src/notesService');
const path = require('path');

async function debugFrontendWorkflow() {
  console.log('=== Debug Frontend Workflow ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  console.log('\n1. Frontend: Initial loadNotes() call:');
  const loadNotesResponse = await service.listNotes();
  console.log('   Notes count:', loadNotesResponse.notes.length);
  console.log('   LinkStats keys:', Object.keys(loadNotesResponse.linkStats));
  console.log('   third-note linkStats:', JSON.stringify(loadNotesResponse.linkStats['third-note'], null, 2));
  
  console.log('\n2. Frontend: User opens third-note:');
  const noteContent = await service.readNote('data/notes/third-note.md');
  console.log('   Note content loaded, length:', noteContent.content.length);
  
  console.log('\n3. Frontend: User types in editor (content unchanged for this test):');
  // For this test, we'll use the same content to isolate the issue
  const editorContent = noteContent.content;
  
  console.log('\n4. Frontend: Auto-save triggers - calling updateNote:');
  const saveResponse = await service.updateNote('data/notes/third-note.md', editorContent);
  console.log('   Save response has linkStats:', !!saveResponse.linkStats);
  console.log('   Save response linkStats keys:', Object.keys(saveResponse.linkStats || {}));
  console.log('   third-note linkStats in response:', JSON.stringify(saveResponse.linkStats?.['third-note'], null, 2));
  
  console.log('\n5. Checking if content actually changed:');
  const originalContentTrimmed = noteContent.content.trim();
  const editorContentTrimmed = editorContent.trim();
  console.log('   Original content === Editor content:', originalContentTrimmed === editorContentTrimmed);
  console.log('   Original content length:', originalContentTrimmed.length);
  console.log('   Editor content length:', editorContentTrimmed.length);
  
  // Let's try a real edit to see if that causes the issue
  console.log('\n6. Simulating actual content change:');
  const modifiedContent = editorContent + '\n\nNew line added!';
  const modifiedSaveResponse = await service.updateNote('data/notes/third-note.md', modifiedContent);
  console.log('   Modified save response has linkStats:', !!modifiedSaveResponse.linkStats);
  console.log('   third-note linkStats after modification:', JSON.stringify(modifiedSaveResponse.linkStats?.['third-note'], null, 2));
  
  // Let's check the file system to see what was actually saved
  console.log('\n7. Checking what was actually saved to disk:');
  const savedContent = await service.readNote('data/notes/third-note.md');
  console.log('   Saved content preview:', JSON.stringify(savedContent.content.substring(0, 100)));
  console.log('   Links still present in saved content:', service.indexManager.extractLinks(savedContent.content));
  
  console.log('\n=== Debug Complete ===');
}

debugFrontendWorkflow().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
