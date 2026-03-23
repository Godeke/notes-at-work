const NotesService = require('../src/notesService');
const path = require('path');

async function debugContentChangeScenarios() {
  console.log('=== Debug Content Change Scenarios ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  // Get initial state
  const initialResponse = await service.listNotes();
  console.log('Initial third-note stats:', JSON.stringify(initialResponse.linkStats['third-note'], null, 2));
  
  // Read original content
  const originalNote = await service.readNote('data/notes/third-note.md');
  console.log('\nOriginal content:');
  console.log(JSON.stringify(originalNote.content));
  console.log('Original extracted links:', service.indexManager.extractLinks(originalNote.content));
  
  // Test scenario 1: Edit that doesn't change links
  console.log('\n=== Scenario 1: Add text without changing links ===');
  const scenario1Content = originalNote.content + '\n\nAdded some text here.';
  console.log('New content preview:', JSON.stringify(scenario1Content.substring(0, 100) + '...'));
  console.log('New extracted links:', service.indexManager.extractLinks(scenario1Content));
  
  const scenario1Response = await service.updateNote('data/notes/third-note.md', scenario1Content);
  console.log('Scenario 1 result - third-note stats:', JSON.stringify(scenario1Response.linkStats['third-note'], null, 2));
  
  // Test scenario 2: Edit that removes a link
  console.log('\n=== Scenario 2: Remove a link ===');
  const scenario2Content = originalNote.content.replace('[[new-note]]', 'new-note');
  console.log('Content after removing [[new-note]] link:');
  console.log(JSON.stringify(scenario2Content));
  console.log('New extracted links:', service.indexManager.extractLinks(scenario2Content));
  
  const scenario2Response = await service.updateNote('data/notes/third-note.md', scenario2Content);
  console.log('Scenario 2 result - third-note stats:', JSON.stringify(scenario2Response.linkStats['third-note'], null, 2));
  console.log('Scenario 2 result - new-note stats:', JSON.stringify(scenario2Response.linkStats['new-note'], null, 2));
  
  // Test scenario 3: Content that might have parsing issues
  console.log('\n=== Scenario 3: Content with potential parsing issues ===');
  const scenario3Content = originalNote.content + '\n\n[[]]  [[  ]]  [[ malformed';
  console.log('Content with malformed links:');
  console.log(JSON.stringify(scenario3Content));
  console.log('New extracted links:', service.indexManager.extractLinks(scenario3Content));
  
  const scenario3Response = await service.updateNote('data/notes/third-note.md', scenario3Content);
  console.log('Scenario 3 result - third-note stats:', JSON.stringify(scenario3Response.linkStats['third-note'], null, 2));
  
  // Restore original content
  console.log('\n=== Restoring original content ===');
  await service.updateNote('data/notes/third-note.md', originalNote.content);
  const finalResponse = await service.listNotes();
  console.log('Final third-note stats:', JSON.stringify(finalResponse.linkStats['third-note'], null, 2));
  
  console.log('\n=== Debug Complete ===');
}

debugContentChangeScenarios().catch(error => {
  console.error('❌ DEBUG FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
