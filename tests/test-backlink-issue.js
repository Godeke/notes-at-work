const IndexManager = require('../src/indexManager');
const FileManager = require('../src/fileManager');
const fs = require('fs').promises;
const path = require('path');

async function testBacklinkIssue() {
  // Create temporary test directories
  const base = path.join(process.cwd(), 'tmp-backlink-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    // Create test files
    await fs.writeFile(path.join(notes, 'note-a.md'), '---\ntitle: Note A\n---\nContent of note A');
    await fs.writeFile(path.join(notes, 'note-b.md'), '---\ntitle: Note B\n---\nThis links to [[note-a]]');
    
    const fileManager = new FileManager({ notes_directory: notes, attachments_directory: path.join(base, 'attachments') });
    const indexManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    
    // Initialize indexes
    await indexManager.rebuildIndexes();
    console.log('Initial link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    // Simulate saving note-a (the note being linked TO)
    const noteAPath = path.join(notes, 'note-a.md');
    const newContent = 'Updated content of note A';
    
    await fileManager.updateNote(noteAPath, newContent);
    const { metadata, content } = await fileManager.readNote(noteAPath);
    
    console.log('Before updateNoteTokensAndLinks:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    // This is what happens during save
    indexManager.updateNoteTokensAndLinks(noteAPath, metadata.title || path.basename(noteAPath, '.md'), content);
    
    console.log('After updateNoteTokensAndLinks:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    // Check if note-a still has inbound links
    const linkStats = indexManager.getLinkStats();
    console.log('Link stats for note-a:', linkStats['note-a']);
    
  } finally {
    // Clean up
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  }
}

testBacklinkIssue().catch(console.error);
