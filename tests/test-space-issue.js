const IndexManager = require('../src/indexManager');
const FileManager = require('../src/fileManager');
const fs = require('fs').promises;
const path = require('path');

async function testSpaceIssue() {
  // Create temporary test directories
  const base = path.join(process.cwd(), 'tmp-space-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    // Create test files - note-a has content, note-b links to note-a
    await fs.writeFile(path.join(notes, 'note-a.md'), '---\ntitle: Note A\n---\nOriginal content of note A');
    await fs.writeFile(path.join(notes, 'note-b.md'), '---\ntitle: Note B\n---\nThis links to [[note-a]]');
    
    const fileManager = new FileManager({ notes_directory: notes, attachments_directory: path.join(base, 'attachments') });
    const indexManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    
    // Initialize indexes
    await indexManager.rebuildIndexes();
    console.log('=== INITIAL STATE ===');
    console.log('Link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    let linkStats = indexManager.getLinkStats();
    console.log('Link stats for note-a:', linkStats['note-a']);
    
    // Simulate what happens when user adds a space to note-a
    const noteAPath = path.join(notes, 'note-a.md');
    const originalContent = '---\ntitle: Note A\n---\nOriginal content of note A';
    const newContentWithSpace = '---\ntitle: Note A\n---\nOriginal content of note A '; // Added a space at the end
    
    console.log('\n=== ADDING A SPACE TO NOTE-A ===');
    console.log('Original content:', JSON.stringify(originalContent));
    console.log('New content:     ', JSON.stringify(newContentWithSpace));
    
    // This simulates what happens during save
    await fileManager.updateNote(noteAPath, newContentWithSpace);
    const { metadata, content } = await fileManager.readNote(noteAPath);
    
    console.log('\n=== BEFORE INDEX UPDATE ===');
    console.log('Link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    // This is the key operation that happens during save
    indexManager.updateNoteTokensAndLinks(noteAPath, metadata.title || path.basename(noteAPath, '.md'), content);
    
    console.log('\n=== AFTER INDEX UPDATE ===');
    console.log('Link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    // Check final link stats
    linkStats = indexManager.getLinkStats();
    console.log('Link stats for note-a:', linkStats['note-a']);
    
    // Let's also check if the issue is in the frontend by simulating what refreshBacklinksPanel does
    console.log('\n=== SIMULATING FRONTEND LOGIC ===');
    const currentSlug = 'note-a';
    const inbound = (linkStats[currentSlug] && linkStats[currentSlug].inboundFrom) || [];
    console.log('Inbound links that should be displayed:', inbound);
    
  } finally {
    // Clean up
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  }
}

testSpaceIssue().catch(console.error);
