const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

async function testImageInlineRendering() {
  console.log('=== Testing Image Inline Rendering Issue ===');

  // Initialize service
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });

  await service.initialize();

  console.log('\n1. Creating a test note with image markdown...');
  
  // Create a test note with image markdown
  const testNotePath = 'data/notes/salesforce.md';
  const testContent = `---
title: Salesforce
updated_at: ${new Date().toISOString()}
---

The note loaded!

![StarCitizen-Misc-Endeavor-Organics - Copy.jpg](data/attachments/salesforce/StarCitizen-Misc-Endeavor-Organics - Copy.jpg)
`;

  await service.updateNote(testNotePath, testContent);
  console.log('✓ Test note created with image markdown');

  console.log('\n2. Checking if attachment directory exists...');
  const attachmentDir = path.join(process.cwd(), 'data/attachments/salesforce');
  try {
    await fs.access(attachmentDir);
    console.log('✓ Attachment directory exists');
    
    const files = await fs.readdir(attachmentDir);
    console.log('Files in attachment dir:', files);
  } catch (error) {
    console.log('✗ Attachment directory does not exist, creating it...');
    await fs.mkdir(attachmentDir, { recursive: true });
    console.log('✓ Attachment directory created');
  }

  console.log('\n3. Copying test image to attachment directory...');
  // Check if we have any existing images to copy
  const sourceImagePaths = [
    'data/attachments/target/Screenshot 2025-08-13 133503.png',
    'data/attachments/rename-test-three/StarCitizen-Misc-Endeavor-Organics.jpg'
  ];

  let imageCopied = false;
  for (const sourcePath of sourceImagePaths) {
    try {
      const fullSourcePath = path.join(process.cwd(), sourcePath);
      await fs.access(fullSourcePath);
      
      const targetImagePath = path.join(attachmentDir, 'StarCitizen-Misc-Endeavor-Organics - Copy.jpg');
      await fs.copyFile(fullSourcePath, targetImagePath);
      console.log(`✓ Image copied from ${sourcePath}`);
      imageCopied = true;
      break;
    } catch (error) {
      console.log(`✗ Could not copy from ${sourcePath}: ${error.message}`);
    }
  }

  if (!imageCopied) {
    console.log('✗ No source image found to copy');
  }

  console.log('\n4. Reading the test note...');
  const note = await service.readNote(testNotePath);
  console.log('Note content:');
  console.log(note.content);

  console.log('\n5. Testing markdown rendering...');
  console.log('The issue appears to be in the frontend rendering.');
  console.log('Check these potential causes:');
  console.log('- Content Security Policy (CSP) blocking file:// URLs');
  console.log('- Image path resolution in the preview renderer');
  console.log('- Missing image file at the specified path');
  console.log('- Frontend markdown-it configuration');

  console.log('\n6. Checking CSP in index.html...');
  const indexPath = path.join(process.cwd(), 'renderer', 'index.html');
  const indexContent = await fs.readFile(indexPath, 'utf8');
  const cspMatch = indexContent.match(/Content-Security-Policy[^>]+>/);
  if (cspMatch) {
    console.log('CSP found:', cspMatch[0]);
    if (cspMatch[0].includes('img-src')) {
      console.log('✓ CSP includes img-src directive');
      if (cspMatch[0].includes('file:')) {
        console.log('✓ CSP allows file: protocol');
      } else {
        console.log('✗ CSP may not allow file: protocol');
      }
    }
  }

  console.log('\n7. Checking markdown-it configuration...');
  const rendererPath = path.join(process.cwd(), 'renderer', 'renderer.js');
  const rendererContent = await fs.readFile(rendererPath, 'utf8');
  
  // Check createMdInstance function
  const mdInstanceMatch = rendererContent.match(/function createMdInstance\(\)[^}]+}/);
  if (mdInstanceMatch) {
    console.log('markdown-it configuration:', mdInstanceMatch[0]);
  }

  // Check renderPreview function
  const renderPreviewMatch = rendererContent.match(/function renderPreview\(\)[^}]+}/);
  if (renderPreviewMatch) {
    console.log('renderPreview function:', renderPreviewMatch[0]);
  }

  console.log('\n8. Recommendations:');
  console.log('1. Ensure the image file exists at the exact path specified');
  console.log('2. Check that the CSP allows file:// URLs for images');
  console.log('3. Verify markdown-it is properly rendering image tags');
  console.log('4. Check browser developer tools for any blocked requests');
  console.log('5. Consider using relative paths instead of absolute file:// URLs');
}

testImageInlineRendering().catch(console.error);
