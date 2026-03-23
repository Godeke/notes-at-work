const NotesService = require('../src/notesService');
const path = require('path');

// Override the updateNote method to add detailed logging
class DiagnosticNotesService extends NotesService {
  async updateNote(relPath, bodyContent) {
    console.log('\n=== DIAGNOSTIC updateNote() ===');
    console.log('Input relPath:', relPath);
    console.log('Input bodyContent length:', bodyContent.length);
    console.log('Input bodyContent preview:', JSON.stringify(bodyContent.substring(0, 100)));
    
    const fullPath = path.join(process.cwd(), relPath);
    console.log('Full path:', fullPath);
    
    // Check current link graph state before update
    const slug = path.basename(fullPath, '.md');
    console.log('Slug:', slug);
    console.log('Link graph before update:');
    console.log('  outbound[' + slug + ']:', this.indexManager.linkGraph.outbound[slug]);
    console.log('  inbound[' + slug + ']:', this.indexManager.linkGraph.inbound[slug]);
    
    // Check what links will be extracted
    const extractedLinks = this.indexManager.extractLinks(bodyContent);
    console.log('Extracted links from content:', extractedLinks);
    
    // Call the parent method
    const result = await super.updateNote(relPath, bodyContent);
    
    console.log('Link graph after update:');
    console.log('  outbound[' + slug + ']:', this.indexManager.linkGraph.outbound[slug]);
    console.log('  inbound[' + slug + ']:', this.indexManager.linkGraph.inbound[slug]);
    
    console.log('Generated linkStats:');
    const linkStatsForThisNote = result.linkStats[slug];
    console.log('  ' + slug + ':', JSON.stringify(linkStatsForThisNote, null, 2));
    
    // Check other notes that should link to this one
    console.log('Checking other notes that should link here:');
    ['new-note', 'second-note', 'target'].forEach(otherSlug => {
      if (result.linkStats[otherSlug]) {
        console.log('  ' + otherSlug + ':', JSON.stringify(result.linkStats[otherSlug], null, 2));
      }
    });
    
    console.log('=== END DIAGNOSTIC ===\n');
    
    return result;
  }
}

async function runDiagnosticTest() {
  console.log('=== Running Diagnostic Test ===');
  
  const service = new DiagnosticNotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  // Get the current third-note content
  const currentNote = await service.readNote('data/notes/third-note.md');
  console.log('Current third-note content:', JSON.stringify(currentNote.content));
  
  // Simulate a save with the same content (like when user types and autosave triggers)
  console.log('\n>>> Calling updateNote with current content...');
  const result = await service.updateNote('data/notes/third-note.md', currentNote.content);
  
  console.log('\n>>> Result summary:');
  console.log('Has linkStats:', !!result.linkStats);
  console.log('LinkStats keys:', Object.keys(result.linkStats || {}));
  
  console.log('\n=== Test Complete ===');
}

runDiagnosticTest().catch(error => {
  console.error('❌ TEST FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
