const IndexManager = require('../src/indexManager');
const FileManager = require('../src/fileManager');
const fs = require('fs').promises;
const path = require('path');

async function testSaveLoadLinkGraph() {
  const base = path.join(process.cwd(), 'tmp-saveload-test');
  const notes = path.join(base, 'notes');
  const indexes = path.join(base, 'indexes');
  
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(indexes, { recursive: true });
    
    // Create test scenario
    await fs.writeFile(path.join(notes, 'note-a.md'), '---\ntitle: Note A\n---\nContent of note A');
    await fs.writeFile(path.join(notes, 'note-b.md'), '---\ntitle: Note B\n---\nThis links to [[note-a]] for reference');
    
    const fileManager = new FileManager({ notes_directory: notes, attachments_directory: path.join(base, 'attachments') });
    const indexManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    
    // Initialize indexes
    await indexManager.rebuildIndexes();
    console.log('After rebuildIndexes, link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    // Manually check what was written to the file
    const linkGraphPath = path.join(indexes, 'link_graph.json');
    const fileContent = await fs.readFile(linkGraphPath, 'utf8');
    console.log('File content after rebuildIndexes:', fileContent);
    
    // Now test update and save
    const noteAPath = path.join(notes, 'note-a.md');
    await fileManager.updateNote(noteAPath, 'Updated content');
    const { metadata, content } = await fileManager.readNote(noteAPath);
    indexManager.updateNoteTokensAndLinks(noteAPath, metadata.title, content);
    
    console.log('After updateNoteTokensAndLinks, link graph:', JSON.stringify(indexManager.linkGraph, null, 2));
    
    await indexManager.saveIndexes();
    
    const fileContentAfterSave = await fs.readFile(linkGraphPath, 'utf8');
    console.log('File content after saveIndexes:', fileContentAfterSave);
    
    // Test loading fresh
    const freshIndexManager = new IndexManager({ notes_directory: notes, indexes_directory: indexes });
    await freshIndexManager.loadIndexes();
    console.log('Fresh instance link graph after loadIndexes:', JSON.stringify(freshIndexManager.linkGraph, null, 2));
    
  } finally {
    // Clean up
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  }
}

testSaveLoadLinkGraph().catch(console.error);
