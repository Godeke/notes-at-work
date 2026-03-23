const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

async function testImageFixAndApp() {
  console.log('=== Testing Image Fix Implementation ===');

  // Create the salesforce note if it doesn't exist
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });

  await service.initialize();

  const testNotePath = 'data/notes/salesforce.md';
  const testContent = `---
title: Salesforce
updated_at: ${new Date().toISOString()}
---

The note loaded!

![StarCitizen-Misc-Endeavor-Organics - Copy.jpg](data/attachments/salesforce/StarCitizen-Misc-Endeavor-Organics - Copy.jpg)
`;

  console.log('1. Creating/updating test note...');
  await service.updateNote(testNotePath, testContent);
  console.log('✓ Test note ready');

  console.log('2. Ensuring test image exists...');
  const attachmentDir = path.join(process.cwd(), 'data/attachments/salesforce');
  const imagePath = path.join(attachmentDir, 'StarCitizen-Misc-Endeavor-Organics - Copy.jpg');
  
  try {
    await fs.access(imagePath);
    console.log('✓ Test image exists');
  } catch {
    console.log('Creating test image...');
    await fs.mkdir(attachmentDir, { recursive: true });
    
    // Copy from another image if available
    const sourcePaths = [
      'data/attachments/target/Screenshot 2025-08-13 133503.png',
      'data/attachments/rename-test-three/StarCitizen-Misc-Endeavor-Organics.jpg'
    ];
    
    for (const sourcePath of sourcePaths) {
      try {
        const fullSourcePath = path.join(process.cwd(), sourcePath);
        await fs.access(fullSourcePath);
        await fs.copyFile(fullSourcePath, imagePath);
        console.log(`✓ Test image copied from ${sourcePath}`);
        break;
      } catch {
        // Continue to next source
      }
    }
  }

  console.log('3. Changes made:');
  console.log('   • Added getWorkspacePath() API method');
  console.log('   • Fixed fixAttachmentImages() function in renderer');
  console.log('   • Function now converts relative paths to file:// URLs');
  
  console.log('4. Next steps:');
  console.log('   • Restart the application (npm start)');
  console.log('   • Open the "salesforce" note');
  console.log('   • The image should now display inline instead of as text');
  
  console.log('5. How the fix works:');
  console.log('   • markdown-it renders ![...](data/attachments/...) as <img src="data/attachments/...">');
  console.log('   • fixAttachmentImages() finds these img tags');
  console.log('   • Converts src="data/attachments/..." to src="file:///C:/full/path/to/image"');
  console.log('   • Browser can then display the image inline');

  console.log('\n6. Testing the path conversion logic:');
  const testRelPath = 'data/attachments/salesforce/StarCitizen-Misc-Endeavor-Organics - Copy.jpg';
  const workspacePath = process.cwd();
  const absolutePath = path.join(workspacePath, testRelPath);
  const fileUrl = 'file:///' + absolutePath.replace(/\\/g, '/').replace(/^([A-Za-z]):\//, (m, d) => d.toUpperCase() + ':/');
  
  console.log(`   Relative path: ${testRelPath}`);
  console.log(`   Workspace: ${workspacePath}`);
  console.log(`   Absolute: ${absolutePath}`);
  console.log(`   File URL: ${fileUrl}`);
  
  console.log('\n✓ Test complete. Ready to restart the app!');
}

testImageFixAndApp().catch(console.error);
