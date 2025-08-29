const fs = require('fs').promises;
const path = require('path');

async function fixExistingImages() {
  console.log('=== Fixing Existing Image References ===');

  const targetPath = 'data/notes/target.md';
  const content = await fs.readFile(targetPath, 'utf8');
  
  console.log('\nOriginal content:');
  console.log(content);

  // Convert relative paths to file:// URLs
  const workspaceRoot = process.cwd();
  
  const fixedContent = content.replace(
    /!\[([^\]]*)\]\(data\/attachments\/([^)]+)\)/g,
    (match, altText, imagePath) => {
      const fullImagePath = path.join(workspaceRoot, 'data', 'attachments', imagePath);
      const fileUrl = 'file:///' + fullImagePath.replace(/\\/g, '/');
      console.log(`\nConverting: ${match}`);
      console.log(`To: ![${altText}](${fileUrl})`);
      return `![${altText}](${fileUrl})`;
    }
  );

  console.log('\nFixed content:');
  console.log(fixedContent);

  // Write the fixed content
  await fs.writeFile(targetPath, fixedContent, 'utf8');
  console.log('\n✓ File updated with file:// URLs');
}

fixExistingImages().catch(console.error);
