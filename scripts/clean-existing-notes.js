const fs = require('fs').promises;
const path = require('path');
const yaml = require('js-yaml');

async function cleanExistingNotes() {
  const notesDir = path.join(process.cwd(), 'data', 'notes');
  
  try {
    const files = await fs.readdir(notesDir);
    
    for (const file of files) {
      if (!file.endsWith('.md')) continue;
      
      const filepath = path.join(notesDir, file);
      const content = await fs.readFile(filepath, 'utf8');
      
      // Parse frontmatter
      if (!content.startsWith('---')) continue;
      
      const endIndex = content.indexOf('\n---', 3);
      if (endIndex === -1) continue;
      
      const yamlText = content.substring(3, endIndex + 1);
      const bodyStart = endIndex + 5; // after "\n---\n"
      let body = content.substring(bodyStart);
      
      // Clean up extra blank lines at the start
      body = body.replace(/^\n+/, ''); // Remove leading newlines
      
      // Reconstruct the file
      const newContent = `---${yamlText}---\n${body ? '\n' + body : ''}`;
      
      await fs.writeFile(filepath, newContent, 'utf8');
      console.log(`Cleaned: ${file}`);
    }
    
    console.log('Done cleaning existing notes.');
  } catch (error) {
    console.error('Error cleaning notes:', error);
  }
}

cleanExistingNotes();
