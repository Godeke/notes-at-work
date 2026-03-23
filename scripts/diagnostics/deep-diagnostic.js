const NotesService = require('./src/notesService');
const path = require('path');

// Create a diagnostic version that logs every step
class DiagnosticIndexManager {
  constructor(indexManager) {
    this.indexManager = indexManager;
  }

  updateLinksForNote(notePath, content) {
    const slug = path.basename(notePath, '.md');
    console.log(`\n=== updateLinksForNote for ${slug} ===`);
    console.log('Input content preview:', JSON.stringify(content.substring(0, 100)));
    
    const newOut = this.indexManager.extractLinks(content);
    console.log('Extracted outbound links:', newOut);
    
    const oldOut = this.indexManager.linkGraph.outbound[slug] || [];
    console.log('Old outbound links:', oldOut);
    
    // Log current inbound state BEFORE any changes
    console.log('Current inbound state BEFORE changes:');
    Object.keys(this.indexManager.linkGraph.inbound || {}).forEach(targetSlug => {
      const inboundList = this.indexManager.linkGraph.inbound[targetSlug] || [];
      if (inboundList.includes(slug)) {
        console.log(`  ${targetSlug} <- [${inboundList.join(', ')}] (includes ${slug})`);
      }
    });
    
    // Remove old outbound edges
    console.log('Removing old outbound edges...');
    for (const tgt of oldOut) {
      console.log(`  Removing ${slug} -> ${tgt}`);
      this.indexManager.linkGraph.inbound[tgt] = (this.indexManager.linkGraph.inbound[tgt] || []).filter(s => s !== slug);
      if (this.indexManager.linkGraph.inbound[tgt] && this.indexManager.linkGraph.inbound[tgt].length === 0) {
        console.log(`  Deleting empty inbound[${tgt}]`);
        delete this.indexManager.linkGraph.inbound[tgt];
      } else {
        console.log(`  inbound[${tgt}] now: [${this.indexManager.linkGraph.inbound[tgt]?.join(', ') || ''}]`);
      }
    }
    
    // Update outbound
    console.log(`Setting outbound[${slug}] = [${newOut.join(', ')}]`);
    this.indexManager.linkGraph.outbound[slug] = newOut;
    
    // Add new outbound edges
    console.log('Adding new outbound edges...');
    for (const tgt of newOut) {
      console.log(`  Adding ${slug} -> ${tgt}`);
      if (!this.indexManager.linkGraph.inbound[tgt]) {
        this.indexManager.linkGraph.inbound[tgt] = [];
        console.log(`  Created new inbound[${tgt}]`);
      }
      if (!this.indexManager.linkGraph.inbound[tgt].includes(slug)) {
        this.indexManager.linkGraph.inbound[tgt].push(slug);
        console.log(`  inbound[${tgt}] now: [${this.indexManager.linkGraph.inbound[tgt].join(', ')}]`);
      } else {
        console.log(`  ${slug} already in inbound[${tgt}]`);
      }
    }
    
    // Log final inbound state
    console.log('Final inbound state AFTER changes:');
    Object.keys(this.indexManager.linkGraph.inbound || {}).forEach(targetSlug => {
      const inboundList = this.indexManager.linkGraph.inbound[targetSlug] || [];
      console.log(`  ${targetSlug} <- [${inboundList.join(', ')}]`);
    });
    
    console.log(`=== End updateLinksForNote for ${slug} ===\n`);
  }

  // Delegate other methods
  getLinkStats() {
    return this.indexManager.getLinkStats();
  }

  extractLinks(content) {
    return this.indexManager.extractLinks(content);
  }

  get linkGraph() {
    return this.indexManager.linkGraph;
  }
}

async function deepDiagnosticSave() {
  console.log('=== Deep Diagnostic Save Test ===');
  
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });
  
  await service.initialize();
  
  // Wrap the indexManager with diagnostic version
  const originalIndexManager = service.indexManager;
  service.indexManager = new DiagnosticIndexManager(originalIndexManager);
  
  console.log('\n1. Initial link graph state:');
  console.log('Outbound links:');
  Object.entries(originalIndexManager.linkGraph.outbound || {}).forEach(([slug, targets]) => {
    console.log(`  ${slug} -> [${targets.join(', ')}]`);
  });
  console.log('Inbound links:');
  Object.entries(originalIndexManager.linkGraph.inbound || {}).forEach(([slug, sources]) => {
    console.log(`  ${slug} <- [${sources.join(', ')}]`);
  });
  
  // Read current third-note content
  const currentContent = await service.readNote('data/notes/third-note.md');
  console.log('\n2. Current third-note content analysis:');
  console.log('Content length:', currentContent.content.length);
  console.log('Extracted links:', originalIndexManager.extractLinks(currentContent.content));
  
  // Check what second-note contains
  const secondNote = await service.readNote('data/notes/second-note.md');
  console.log('\n3. Second-note outbound links:', originalIndexManager.extractLinks(secondNote.content));
  
  // Now perform the save that's causing issues
  console.log('\n4. ===== PERFORMING SAVE OPERATION =====');
  const saveResult = await service.updateNote('data/notes/third-note.md', currentContent.content);
  
  console.log('\n5. Final results:');
  console.log('Save result linkStats for third-note:', JSON.stringify(saveResult.linkStats['third-note'], null, 2));
  console.log('Save result linkStats for second-note:', JSON.stringify(saveResult.linkStats['second-note'], null, 2));
  
  console.log('\n=== Deep Diagnostic Complete ===');
}

deepDiagnosticSave().catch(error => {
  console.error('❌ DIAGNOSTIC FAILED:', error.message);
  console.error(error.stack);
  process.exit(1);
});
