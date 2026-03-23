const IndexManager = require('../src/indexManager');
const FileManager = require('../src/fileManager');
const fs = require('fs').promises;
const path = require('path');

async function testLinkStatsConsistency() {
  const base = path.join(process.cwd(), 'tmp-linkstats-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    // Create test scenario: note-a has content, note-b links to note-a
    await fs.writeFile(path.join(notes, 'note-a.md'), '---\ntitle: Note A\n---\nContent of note A');
    await fs.writeFile(path.join(notes, 'note-b.md'), '---\ntitle: Note B\n---\nThis links to [[note-a]] for reference');
    
    const fileManager = new FileManager({ notes_directory: notes, attachments_directory: path.join(base, 'attachments') });
    const indexManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    
    // Initialize indexes
    await indexManager.rebuildIndexes();
    console.log('=== INITIAL STATE ===');
    console.log('Link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    let linkStats = indexManager.getLinkStats();
    console.log('LinkStats note-a:', JSON.stringify(linkStats['note-a'], null, 2));
    console.log('LinkStats note-b:', JSON.stringify(linkStats['note-b'], null, 2));
    
    // Simulate the exact save process that happens in main.js
    console.log('\n=== SIMULATING SAVE OF NOTE-A ===');
    const noteAPath = path.join(notes, 'note-a.md');
    const newContent = 'Updated content of note A with more details';
    
    // Step 1: Update the file
    console.log('1. Updating file...');
    await fileManager.updateNote(noteAPath, newContent);
    
    // Step 2: Re-read the file
    console.log('2. Re-reading file...');
    const { metadata, content } = await fileManager.readNote(noteAPath);
    console.log('   Read metadata:', metadata);
    console.log('   Read content:', content);
    
    // Step 3: Update indexes
    console.log('3. Updating indexes...');
    console.log('   Link graph before updateNoteTokensAndLinks:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    indexManager.updateNoteTokensAndLinks(noteAPath, metadata.title || path.basename(noteAPath, '.md'), content);
    
    console.log('   Link graph after updateNoteTokensAndLinks:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    // Step 4: Save indexes
    console.log('4. Saving indexes...');
    await indexManager.saveIndexes();
    
    // Step 5: Get link stats (this is what gets returned to frontend)
    console.log('5. Getting link stats...');
    linkStats = indexManager.getLinkStats();
    console.log('   LinkStats note-a after save:', JSON.stringify(linkStats['note-a'], null, 2));
    console.log('   LinkStats note-b after save:', JSON.stringify(linkStats['note-b'], null, 2));
    
    // Test the getLinkStats method in isolation
    console.log('\n=== TESTING GETLINKSTATS METHOD ===');
    const freshIndexManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    await freshIndexManager.loadIndexes();
    const freshStats = freshIndexManager.getLinkStats();
    console.log('Fresh LinkStats note-a:', JSON.stringify(freshStats['note-a'], null, 2));
    console.log('Fresh LinkStats note-b:', JSON.stringify(freshStats['note-b'], null, 2));
    console.log('Fresh link graph:', JSON.stringify(freshIndexManager.linkGraph, null, 2));
    
  } finally {
    // Clean up
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  }
}

testLinkStatsConsistency().catch(console.error);
