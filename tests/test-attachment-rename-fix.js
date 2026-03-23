const path = require('path');
const fs = require('fs').promises;
const NotesService = require('../src/notesService');

async function testAttachmentRenameFix() {
  console.log('=== Testing Attachment Rename Fix ===');

  try {
    // Test with a temporary service instance
    const testDir = path.join(process.cwd(), 'tmp-attachment-test');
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

    console.log('1. Creating test note with attachment reference...');
    
    // Create a note with attachment reference
    const noteWithAttachment = await service.createNoteWithSlug(
      'Test Note With Image', 
      'test-note', 
      'This note has an image: ![Test Image](data/attachments/test-note/test-image.jpg)\n\nAnd another: ![Second Image](data/attachments/test-note/second.png)'
    );
    
    console.log(`   Created note: ${noteWithAttachment.slug}`);

    // Create fake attachment directory and files
    const oldAttachmentDir = path.join(attachmentsDir, 'test-note');
    await fs.mkdir(oldAttachmentDir, { recursive: true });
    await fs.writeFile(path.join(oldAttachmentDir, 'test-image.jpg'), 'fake image content');
    await fs.writeFile(path.join(oldAttachmentDir, 'second.png'), 'fake image content 2');

    console.log('   Created fake attachments');

    // Create another note that also references these attachments
    const noteWithCrossRef = await service.createNoteWithSlug(
      'Cross Reference Note', 
      'cross-ref', 
      'This note references another note\'s attachment: ![Cross Ref](data/attachments/test-note/test-image.jpg)'
    );
    
    console.log(`   Created cross-reference note: ${noteWithCrossRef.slug}`);

    console.log('\n2. Checking initial content...');
    const initialNote = await service.readNote(noteWithAttachment.path);
    console.log(`   Initial content: ${initialNote.content}`);
    
    const initialCrossRef = await service.readNote(noteWithCrossRef.path);
    console.log(`   Cross-ref content: ${initialCrossRef.content}`);

    console.log('\n3. Renaming note (should update attachment references)...');
    const renameResult = await service.renameNote(noteWithAttachment.path, 'Renamed Image Note');
    
    if (renameResult.error) {
      throw new Error('Rename failed: ' + renameResult.error);
    }

    console.log(`   Renamed: ${renameResult.oldSlug} → ${renameResult.newSlug}`);

    console.log('\n4. Checking updated content...');
    const renamedNote = await service.readNote(renameResult.newPath);
    console.log(`   Renamed note content: ${renamedNote.content}`);
    
    const updatedCrossRef = await service.readNote(noteWithCrossRef.path);
    console.log(`   Updated cross-ref content: ${updatedCrossRef.content}`);

    console.log('\n5. Verifying attachment references were updated...');
    
    // Check if the renamed note's content was updated
    const hasOldAttachmentRef = renamedNote.content.includes('data/attachments/test-note/');
    const hasNewAttachmentRef = renamedNote.content.includes(`data/attachments/${renameResult.newSlug}/`);
    
    if (hasOldAttachmentRef) {
      console.log('   ✗ Renamed note still contains old attachment references');
    } else if (hasNewAttachmentRef) {
      console.log('   ✓ Renamed note has updated attachment references');
    } else {
      console.log('   ? Renamed note doesn\'t contain expected attachment references');
    }

    // Check if the cross-reference note was also updated
    const crossRefHasOldRef = updatedCrossRef.content.includes('data/attachments/test-note/');
    const crossRefHasNewRef = updatedCrossRef.content.includes(`data/attachments/${renameResult.newSlug}/`);
    
    if (crossRefHasOldRef) {
      console.log('   ✗ Cross-reference note still contains old attachment references');
    } else if (crossRefHasNewRef) {
      console.log('   ✓ Cross-reference note has updated attachment references');
    } else {
      console.log('   ? Cross-reference note doesn\'t contain expected attachment references');
    }

    console.log('\n6. Verifying attachment directory was moved...');
    const newAttachmentDir = path.join(attachmentsDir, renameResult.newSlug);
    
    try {
      await fs.access(path.join(newAttachmentDir, 'test-image.jpg'));
      console.log('   ✓ Attachment files were moved to new directory');
    } catch (e) {
      console.log('   ✗ Attachment files were not moved correctly');
    }

    try {
      await fs.access(oldAttachmentDir);
      console.log('   ✗ Old attachment directory still exists');
    } catch (e) {
      console.log('   ✓ Old attachment directory was removed');
    }

    console.log('\n=== Attachment Rename Fix Test Completed! ===');

  } catch (error) {
    console.error('Test failed:', error);
  } finally {
    // Cleanup
    try {
      await fs.rm(path.join(process.cwd(), 'tmp-attachment-test'), { recursive: true, force: true });
      console.log('\n(Test directory cleaned up)');
    } catch (e) {
      console.log('\n(Cleanup failed, but test completed)');
    }
  }
}

testAttachmentRenameFix().catch(console.error);
