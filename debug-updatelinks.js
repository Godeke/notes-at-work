const IndexManager = require('./src/indexManager');
const fs = require('fs').promises;

async function debugUpdateLinksForNote() {
  console.log('=== Debug updateLinksForNote ===');
  
  const indexManager = new IndexManager();
  await indexManager.loadIndexes();
  
  console.log('\n--- BEFORE updateLinksForNote ---');
  console.log('Target backlinks:', indexManager.backLinks.target);
  console.log('Target linkStats:', indexManager.getLinkStats().target);
  
  // Read the target content (same as what auto-save would send)
  const targetContent = await fs.readFile('data/notes/target.md', 'utf8');
  const targetPath = 'data/notes/target.md';
  
  console.log('\n--- Target content analysis ---');
  const links = indexManager.extractLinks(targetContent);
  console.log('Links extracted from target content:', links);
  
  console.log('\n--- CALLING updateLinksForNote ---');
  console.log('Calling updateLinksForNote with:');
  console.log('  notePath:', targetPath);
  console.log('  content length:', targetContent.length);
  
  // This is the exact call that happens during save
  indexManager.updateLinksForNote(targetPath, targetContent);
  
  console.log('\n--- AFTER updateLinksForNote ---');
  console.log('Target backlinks:', indexManager.backLinks.target);
  console.log('Target linkStats:', indexManager.getLinkStats().target);
  
  console.log('\n--- Checking all backlinks ---');
  Object.keys(indexManager.backLinks).forEach(slug => {
    const backlinks = indexManager.backLinks[slug];
    console.log(`${slug}: [${backlinks.join(',')}]`);
  });
  
  console.log('\n--- Checking if other notes still point to target ---');
  ['new-note', 'second-note', 'third-note'].forEach(async slug => {
    try {
      const noteContent = await fs.readFile(`data/notes/${slug}.md`, 'utf8');
      const hasTargetLink = noteContent.includes('[[target]]');
      const extractedLinks = indexManager.extractLinks(noteContent);
      console.log(`${slug}: contains [[target]] = ${hasTargetLink}, extracted links = [${extractedLinks.join(',')}]`);
    } catch (e) {
      console.log(`${slug}: error reading - ${e.message}`);
    }
  });
}

debugUpdateLinksForNote().catch(console.error);
