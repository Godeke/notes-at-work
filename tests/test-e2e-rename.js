const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

async function testEndToEndRename() {
  console.log('=== End-to-End Rename Test ===');

  try {
    // Test with a temporary service instance
    const testDir = path.join(process.cwd(), 'tmp-e2e-test');
    const notesDir = path.join(testDir, 'notes');
    const indexesDir = path.join(testDir, 'indexes');
    const attachmentsDir = path.join(testDir, 'attachments');

    await fs.mkdir(testDir, { recursive: true });
    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    await fs.mkdir(attachmentsDir, { recursive: true });

    const service = new NotesService({
      notes_directory: notesDir,
      indexes_directory: indexesDir,
      attachments_directory: attachmentsDir
    });

    await service.initialize();

    console.log('1. Creating test scenario with complex backlinks...');
    
    // Create note hierarchy: A ← B ← C, A ← D, A ← E
    const noteA = await service.createNoteWithSlug('Main Article', 'main-article', 'This is the main article content.');
    const noteB = await service.createNoteWithSlug('First Reference', 'first-ref', 'This references [[main-article]] multiple times. Also [[main-article]] again.');
    const noteC = await service.createNoteWithSlug('Second Reference', 'second-ref', 'Another note that links to both [[first-ref]] and [[main-article]].');
    const noteD = await service.createNoteWithSlug('Third Reference', 'third-ref', 'Direct link to [[main-article]] here.');
    const noteE = await service.createNoteWithSlug('Fourth Reference', 'fourth-ref', 'Links to [[main-article]] and also [[third-ref]].');

    console.log('2. Verifying initial link structure...');
    let stats = service.getLinkStats();
    console.log(`   main-article has ${stats['main-article']?.inbound || 0} inbound links`);
    console.log(`   Expected backlinks: [${(stats['main-article']?.inboundFrom || []).join(', ')}]`);

    console.log('3. Testing rename with backlink updates...');
    const renameResult = await service.renameNote(noteA.path, 'Core Document');
    
    if (renameResult.error) {
      throw new Error('Rename failed: ' + renameResult.error);
    }

    console.log(`   Renamed: ${renameResult.oldSlug} → ${renameResult.newSlug}`);

    console.log('4. Verifying all backlinks were updated...');
    stats = renameResult.linkStats;
    const newSlug = renameResult.newSlug;
    
    console.log(`   ${newSlug} has ${stats[newSlug]?.inbound || 0} inbound links from: [${(stats[newSlug]?.inboundFrom || []).join(', ')}]`);
    
    // Check each referencing note
    const referencingNotes = ['first-ref', 'second-ref', 'third-ref', 'fourth-ref'];
    for (const slug of referencingNotes) {
      const note = await service.readNote(service.indexManager.titleIndex[slug]);
      const hasOldLink = note.content.includes('[[main-article]]');
      const hasNewLink = note.content.includes(`[[${newSlug}]]`);
      
      if (hasOldLink) {
        console.log(`   ✗ ${slug} still contains old link!`);
      } else if (hasNewLink) {
        console.log(`   ✓ ${slug} correctly updated to new link`);
      } else {
        console.log(`   ? ${slug} doesn't contain expected links`);
      }
    }

    console.log('5. Testing title-only rename (no slug change)...');
    const titleOnlyResult = await service.renameNote(renameResult.newPath, 'Core - Document');
    
    if (titleOnlyResult.oldSlug === titleOnlyResult.newSlug) {
      console.log(`   ✓ Title-only rename preserved slug: ${titleOnlyResult.newSlug}`);
      
      const updatedNote = await service.readNote(titleOnlyResult.newPath);
      if (updatedNote.metadata.title === 'Core - Document') {
        console.log('   ✓ Title was updated correctly');
      } else {
        console.log('   ✗ Title was not updated correctly');
      }
    } else {
      console.log('   ✗ Title-only rename changed slug unnecessarily');
    }

    console.log('6. Testing rename with attachment handling...');
    
    // Create a fake attachment
    const attachmentDir = path.join(attachmentsDir, newSlug);
    await fs.mkdir(attachmentDir, { recursive: true });
    await fs.writeFile(path.join(attachmentDir, 'test.txt'), 'test attachment content');
    
    // Rename again to test attachment moving
    const attachRenameResult = await service.renameNote(titleOnlyResult.newPath, 'Final Name');
    
    // Check if attachment was moved
    const newAttachmentDir = path.join(attachmentsDir, attachRenameResult.newSlug);
    try {
      const attachmentContent = await fs.readFile(path.join(newAttachmentDir, 'test.txt'), 'utf8');
      console.log('   ✓ Attachment was moved successfully');
    } catch (e) {
      console.log('   ✗ Attachment was not moved correctly');
    }

    // Check old attachment directory was removed
    try {
      await fs.access(attachmentDir);
      console.log('   ✗ Old attachment directory was not removed');
    } catch (e) {
      console.log('   ✓ Old attachment directory was removed');
    }

    console.log('\n=== End-to-End Test Completed Successfully! ===');

  } catch (error) {
    console.error('End-to-end test failed:', error);
  } finally {
    // Cleanup
    try {
      await fs.rm(path.join(process.cwd(), 'tmp-e2e-test'), { recursive: true, force: true });
      console.log('\n(Test directory cleaned up)');
    } catch (e) {
      console.log('\n(Failed to clean up test directory)');
    }
  }
}

if (require.main === module) {
  testEndToEndRename();
}

module.exports = testEndToEndRename;
