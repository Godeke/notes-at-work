const IndexManager = require('./src/indexManager');
const fs = require('fs').promises;

async function debugStepByStep() {
  console.log('=== Debug Step by Step Rebuild ===');
  
  const indexManager = new IndexManager();
  
  // Clear everything to simulate fresh rebuild
  indexManager.forwardLinks = {};
  indexManager.backLinks = {};
  
  console.log('\n--- Processing new-note.md (should add backlinks to target) ---');
  
  const newNoteContent = await fs.readFile('data/notes/new-note.md', 'utf8');
  const newNotePath = 'data/notes/new-note.md';
  
  console.log('new-note content preview:', newNoteContent.substring(0, 200) + '...');
  
  const extractedLinks = indexManager.extractLinks(newNoteContent);
  console.log('Links extracted from new-note:', extractedLinks);
  
  console.log('\nBEFORE updateLinksForNote:');
  console.log('  forwardLinks[new-note]:', indexManager.forwardLinks['new-note']);
  console.log('  backLinks[target]:', indexManager.backLinks['target']);
  
  // Call the method that should build the backlinks
  indexManager.updateLinksForNote(newNotePath, newNoteContent);
  
  console.log('\nAFTER updateLinksForNote:');
  console.log('  forwardLinks[new-note]:', indexManager.forwardLinks['new-note']);
  console.log('  backLinks[target]:', indexManager.backLinks['target']);
  
  console.log('\n--- Processing target.md ---');
  
  const targetContent = await fs.readFile('data/notes/target.md', 'utf8');
  const targetPath = 'data/notes/target.md';
  
  console.log('BEFORE processing target:');
  console.log('  backLinks[target]:', indexManager.backLinks['target']);
  
  indexManager.updateLinksForNote(targetPath, targetContent);
  
  console.log('AFTER processing target:');
  console.log('  backLinks[target]:', indexManager.backLinks['target']);
  
  console.log('\n--- Final state ---');
  console.log('All forward links:', indexManager.forwardLinks);
  console.log('All back links:', indexManager.backLinks);
}

debugStepByStep().catch(console.error);
