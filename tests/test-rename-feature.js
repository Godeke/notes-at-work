const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

async function testRenameFeature() {
  console.log('=== Testing Note Rename Feature ===');

  // Setup test environment
  const testDir = path.join(process.cwd(), 'tmp-rename-test');
  const notesDir = path.join(testDir, 'notes');
  const indexesDir = path.join(testDir, 'indexes');
  const attachmentsDir = path.join(testDir, 'attachments');

  await fs.mkdir(testDir, { recursive: true });
  await fs.mkdir(notesDir, { recursive: true });
  await fs.mkdir(indexesDir, { recursive: true });
  await fs.mkdir(attachmentsDir, { recursive: true });

  try {
    // Create service instance
    const service = new NotesService({
      notes_directory: notesDir,
      indexes_directory: indexesDir,
      attachments_directory: attachmentsDir
    });

    await service.initialize();

    console.log('1. Creating test notes...');
    
    // Create note A that will be renamed
    const noteA = await service.createNoteWithSlug('Original Title', 'note-a', 'This is the original note content.');
    console.log(`   Created note A: ${noteA.slug} at ${noteA.path}`);

    // Create note B that links to note A
    const noteB = await service.createNoteWithSlug('Note B', 'note-b', 'This note links to [[note-a]] and mentions it again: [[note-a]].');
    console.log(`   Created note B: ${noteB.slug} at ${noteB.path}`);

    // Create note C that also links to note A
    const noteC = await service.createNoteWithSlug('Note C', 'note-c', 'Another note that references [[note-a]] in its content.');
    console.log(`   Created note C: ${noteC.slug} at ${noteC.path}`);

    console.log('\n2. Checking initial backlinks...');
    const initialStats = service.getLinkStats();
    console.log(`   note-a has ${initialStats['note-a']?.inbound || 0} inbound links from: [${(initialStats['note-a']?.inboundFrom || []).join(', ')}]`);
    console.log(`   note-b has ${initialStats['note-b']?.outbound || 0} outbound links to: [${(initialStats['note-b']?.outboundTo || []).join(', ')}]`);
    console.log(`   note-c has ${initialStats['note-c']?.outbound || 0} outbound links to: [${(initialStats['note-c']?.outboundTo || []).join(', ')}]`);

    console.log('\n3. Renaming note-a to "Renamed Note"...');
    const renameResult = await service.renameNote(noteA.path, 'Renamed Note');
    
    if (renameResult.error) {
      throw new Error('Rename failed: ' + renameResult.error);
    }
    
    console.log(`   Rename successful: ${renameResult.oldSlug} → ${renameResult.newSlug}`);
    console.log(`   New path: ${renameResult.newPath}`);

    console.log('\n4. Verifying backlinks were updated...');
    const updatedStats = renameResult.linkStats;
    const newSlug = renameResult.newSlug;
    
    console.log(`   ${newSlug} has ${updatedStats[newSlug]?.inbound || 0} inbound links from: [${(updatedStats[newSlug]?.inboundFrom || []).join(', ')}]`);
    console.log(`   note-b has ${updatedStats['note-b']?.outbound || 0} outbound links to: [${(updatedStats['note-b']?.outboundTo || []).join(', ')}]`);
    console.log(`   note-c has ${updatedStats['note-c']?.outbound || 0} outbound links to: [${(updatedStats['note-c']?.outboundTo || []).join(', ')}]`);

    console.log('\n5. Checking file contents were updated...');
    
    // Check that note B content was updated
    const noteBContent = await service.readNote(noteB.path);
    console.log(`   Note B content: "${noteBContent.content}"`);
    if (noteBContent.content.includes(`[[${newSlug}]]`) && !noteBContent.content.includes('[[note-a]]')) {
      console.log('   ✓ Note B backlinks correctly updated');
    } else {
      console.log('   ✗ Note B backlinks NOT updated correctly');
    }

    // Check that note C content was updated
    const noteCContent = await service.readNote(noteC.path);
    console.log(`   Note C content: "${noteCContent.content}"`);
    if (noteCContent.content.includes(`[[${newSlug}]]`) && !noteCContent.content.includes('[[note-a]]')) {
      console.log('   ✓ Note C backlinks correctly updated');
    } else {
      console.log('   ✗ Note C backlinks NOT updated correctly');
    }

    // Check that the renamed note still exists and has correct title
    const renamedNoteContent = await service.readNote(renameResult.newPath);
    console.log(`   Renamed note title: "${renamedNoteContent.metadata.title}"`);
    if (renamedNoteContent.metadata.title === 'Renamed Note') {
      console.log('   ✓ Renamed note has correct title');
    } else {
      console.log('   ✗ Renamed note title incorrect');
    }

    console.log('\n6. Verifying old note file was deleted...');
    try {
      await fs.access(path.join(notesDir, 'note-a.md'));
      console.log('   ✗ Old note file still exists');
    } catch (e) {
      console.log('   ✓ Old note file was deleted');
    }

    console.log('\n7. Testing title-only rename (same slug)...');
    const titleOnlyResult = await service.renameNote(renameResult.newPath, 'Renamed - Note');
    if (titleOnlyResult.oldSlug === titleOnlyResult.newSlug) {
      console.log(`   ✓ Title-only rename worked: slug stayed as ${titleOnlyResult.newSlug}`);
      
      const titleOnlyContent = await service.readNote(titleOnlyResult.newPath);
      if (titleOnlyContent.metadata.title === 'Renamed - Note') {
        console.log('   ✓ Title was updated correctly');
      } else {
        console.log('   ✗ Title was not updated correctly');
      }
    } else {
      console.log(`   ✗ Title-only rename created new slug unnecessarily: ${titleOnlyResult.oldSlug} → ${titleOnlyResult.newSlug}`);
    }

    console.log('\n=== All tests completed successfully! ===');

  } catch (error) {
    console.error('Test failed:', error);
  } finally {
    // Cleanup
    try {
      await fs.rm(testDir, { recursive: true, force: true });
      console.log('\n(Test directory cleaned up)');
    } catch (e) {
      console.log('\n(Failed to clean up test directory)');
    }
  }
}

if (require.main === module) {
  testRenameFeature();
}

module.exports = testRenameFeature;
