const IndexManager = require('../src/indexManager');
const FileManager = require('../src/fileManager');
const fs = require('fs').promises;
const path = require('path');

async function testBacklinkSaveIssue() {
  const base = path.join(process.cwd(), 'tmp-backlink-save-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    // Create test files - note-a is linked TO by note-b
    await fs.writeFile(path.join(notes, 'note-a.md'), '---\ntitle: Note A\n---\nOriginal content of note A');
    await fs.writeFile(path.join(notes, 'note-b.md'), '---\ntitle: Note B\n---\nThis links to [[note-a]] for reference');
    
    const fileManager = new FileManager({ notes_directory: notes, attachments_directory: path.join(base, 'attachments') });
    const indexManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    
    // Initialize indexes
    await indexManager.rebuildIndexes();
    console.log('1. Initial state:');
    console.log('   Link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    let linkStats = indexManager.getLinkStats();
    console.log('   note-a inbound links:', linkStats['note-a']?.inbound, 'from:', linkStats['note-a']?.inboundFrom);
    console.log('   note-b inbound links:', linkStats['note-b']?.inbound, 'from:', linkStats['note-b']?.inboundFrom);
    
    // Now simulate what happens when we edit note-a (the note that OTHER notes link to)
    console.log('\n2. Editing note-a (note that is linked TO by others)...');
    const noteAPath = path.join(notes, 'note-a.md');
    const newContentA = 'Updated content of note A - now with more details';
    
    // This simulates the save process from main.js
    await fileManager.updateNote(noteAPath, newContentA);
    const { metadata: metaA, content: contentA } = await fileManager.readNote(noteAPath);
    indexManager.updateNoteTokensAndLinks(noteAPath, metaA.title || path.basename(noteAPath, '.md'), contentA);
    
    console.log('   After saving note-a:');
    console.log('   Link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    linkStats = indexManager.getLinkStats();
    console.log('   note-a inbound links:', linkStats['note-a']?.inbound, 'from:', linkStats['note-a']?.inboundFrom);
    console.log('   note-b inbound links:', linkStats['note-b']?.inbound, 'from:', linkStats['note-b']?.inboundFrom);
    
    // Now test editing note-b (the note that links TO others)
    console.log('\n3. Editing note-b (note that links to others)...');
    const noteBPath = path.join(notes, 'note-b.md');
    const newContentB = 'This still links to [[note-a]] but now also has [[note-c]]';
    
    // First we need to create note-c for the link to be valid
    await fs.writeFile(path.join(notes, 'note-c.md'), '---\ntitle: Note C\n---\nNew note C');
    
    await fileManager.updateNote(noteBPath, newContentB);
    const { metadata: metaB, content: contentB } = await fileManager.readNote(noteBPath);
    indexManager.updateNoteTokensAndLinks(noteBPath, metaB.title || path.basename(noteBPath, '.md'), contentB);
    
    console.log('   After saving note-b:');
    console.log('   Link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    linkStats = indexManager.getLinkStats();
    console.log('   note-a inbound links:', linkStats['note-a']?.inbound, 'from:', linkStats['note-a']?.inboundFrom);
    console.log('   note-b inbound links:', linkStats['note-b']?.inbound, 'from:', linkStats['note-b']?.inboundFrom);
    console.log('   note-c inbound links:', linkStats['note-c']?.inbound, 'from:', linkStats['note-c']?.inboundFrom);
    
  } finally {
    // Clean up
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  }
}

testBacklinkSaveIssue().catch(console.error);
