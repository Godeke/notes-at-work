const NotesService = require('../src/notesService');
const fs = require('fs').promises;
const path = require('path');

async function testImageRendering() {
  console.log('=== Testing Image Rendering Issue ===');

  // Initialize service with workspace collection
  const service = new NotesService({
    notes_directory: path.join(process.cwd(), 'data', 'notes'),
    indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
    attachments_directory: path.join(process.cwd(), 'data', 'attachments')
  });

  await service.initialize();

  console.log('\n1. Checking target note with image...');
  const targetPath = 'data/notes/target.md';
  const targetNote = await service.readNote(targetPath);
  
  console.log('Target note content:');
  console.log(targetNote.content);
  console.log('\nTarget note metadata:');
  console.log(targetNote.metadata);

  console.log('\n2. Checking attachment files...');
  const attachmentDir = path.join(process.cwd(), 'data/attachments/target');
  try {
    const attachments = await fs.readdir(attachmentDir);
    console.log('Attachments found:', attachments);
    
    for (const attachment of attachments) {
      const attachmentPath = path.join(attachmentDir, attachment);
      const stats = await fs.stat(attachmentPath);
      console.log(`- ${attachment}: ${stats.size} bytes`);
    }
  } catch (error) {
    console.log('No attachments directory found:', error.message);
  }

  console.log('\n3. Checking image paths in content...');
  const imageMatches = targetNote.content.match(/!\[([^\]]*)\]\(([^)]+)\)/g);
  if (imageMatches) {
    console.log('Image references found:');
    imageMatches.forEach((match, index) => {
      const pathMatch = match.match(/\(([^)]+)\)/);
      if (pathMatch) {
        const imagePath = pathMatch[1];
        console.log(`${index + 1}. ${match}`);
        console.log(`   Path: ${imagePath}`);
        
        // Check if file exists
        const fullPath = path.join(process.cwd(), imagePath);
        fs.access(fullPath)
          .then(() => console.log(`   ✓ File exists at: ${fullPath}`))
          .catch(() => console.log(`   ✗ File NOT found at: ${fullPath}`));
      }
    });
  } else {
    console.log('No image references found in content');
  }

  console.log('\n4. Testing with clean content...');
  // Clean up the target.md file which has multiple frontmatter blocks
  const lines = targetNote.content.split('\n');
  let contentStart = 0;
  let frontmatterCount = 0;
  
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === '---') {
      frontmatterCount++;
      if (frontmatterCount >= 2) {
        contentStart = i + 1;
        break;
      }
    }
  }
  
  const cleanContent = lines.slice(contentStart).join('\n').trim();
  console.log('Clean content (after removing duplicate frontmatter):');
  console.log(cleanContent);

  // Save the cleaned version
  console.log('\n5. Saving cleaned version...');
  await service.updateNote(targetPath, cleanContent);
  console.log('✓ Cleaned version saved');
}

testImageRendering().catch(console.error);
