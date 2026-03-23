const NotesService = require('../src/notesService');

async function testAttachmentUpdateMethod() {
  console.log('=== Testing Attachment Reference Update Method ===');
  
  try {
    const service = new NotesService();
    
    // Test the updateAttachmentReferences method directly
    const testContent = 'Here is an image: ![StarCitizen-Misc-Endeavor-Organics.jpg](data/attachments/fourth-note/StarCitizen-Misc-Endeavor-Organics.jpg)\n\nAnd another: ![Test](data/attachments/fourth-note/test.png)';
    
    console.log('Original content:');
    console.log(testContent);
    
    const updatedContent = service.updateAttachmentReferences(testContent, 'fourth-note', 'rename-test');
    
    console.log('\nUpdated content:');
    console.log(updatedContent);
    
    console.log('\nVerification:');
    console.log('✓ Method exists:', typeof service.updateAttachmentReferences === 'function');
    console.log('✓ Old references removed:', !updatedContent.includes('data/attachments/fourth-note/'));
    console.log('✓ New references added:', updatedContent.includes('data/attachments/rename-test/'));
    
  } catch (error) {
    console.error('Test failed:', error);
  }
}

testAttachmentUpdateMethod().catch(console.error);
