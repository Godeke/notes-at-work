const FileManager = require('../src/fileManager');
const path = require('path');
const fs = require('fs').promises;

describe('Newline regression prevention', () => {
  const base = path.join(process.cwd(), 'tmp-newline-test');
  const notesDir = path.join(base, 'notes');
  let fm;

  beforeAll(async () => {
    await fs.mkdir(notesDir, { recursive: true });
    fm = new FileManager({ notes_directory: notesDir });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch(e){}
  });

  test('should not add newlines to top of content on save', async () => {
    // Create a note with some content
    const title = 'Test Note';
    const originalContent = 'This is the original content.\n\nWith multiple paragraphs.';
    const filePath = await fm.createNote(title, originalContent);
    
    // Read the note to get the initial content
    let { content } = await fm.readNote(filePath);
    const initialContentLines = content.split('\n');
    
    // Update the note multiple times with the same content
    for (let i = 0; i < 5; i++) {
      await fm.updateNote(filePath, content);
      const { content: updatedContent } = await fm.readNote(filePath);
      
      // Content should remain exactly the same
      expect(updatedContent).toBe(content);
      
      // Number of lines should not increase
      const updatedLines = updatedContent.split('\n');
      expect(updatedLines.length).toBe(initialContentLines.length);
      
      // The first non-empty line should remain the same
      const firstNonEmptyLineInitial = initialContentLines.find(line => line.trim() !== '');
      const firstNonEmptyLineUpdated = updatedLines.find(line => line.trim() !== '');
      expect(firstNonEmptyLineUpdated).toBe(firstNonEmptyLineInitial);
      
      content = updatedContent;
    }
  });

  test('should handle content with leading newlines correctly', async () => {
    const title = 'Test Note with Leading Newlines';
    const originalContent = '\n\nThis content starts with newlines';
    const filePath = await fm.createNote(title, originalContent);
    
    let { content } = await fm.readNote(filePath);
    const initialNewlineCount = (content.match(/^\n*/)[0] || '').length;
    
    // Update multiple times
    for (let i = 0; i < 3; i++) {
      await fm.updateNote(filePath, content);
      const { content: updatedContent } = await fm.readNote(filePath);
      
      // Leading newline count should not increase
      const updatedNewlineCount = (updatedContent.match(/^\n*/)[0] || '').length;
      expect(updatedNewlineCount).toBe(initialNewlineCount);
      
      content = updatedContent;
    }
  });

  test('should handle empty content correctly', async () => {
    const title = 'Empty Note';
    const filePath = await fm.createNote(title, '');
    
    // Read initial content
    let { content } = await fm.readNote(filePath);
    expect(content).toBe('');
    
    // Update with empty content multiple times
    for (let i = 0; i < 3; i++) {
      await fm.updateNote(filePath, '');
      const { content: updatedContent } = await fm.readNote(filePath);
      expect(updatedContent).toBe('');
    }
    
    // Update with some content
    const newContent = 'Now has content';
    await fm.updateNote(filePath, newContent);
    const { content: finalContent } = await fm.readNote(filePath);
    expect(finalContent).toBe(newContent);
    
    // Update again with same content - should not add newlines
    await fm.updateNote(filePath, finalContent);
    const { content: finalContent2 } = await fm.readNote(filePath);
    expect(finalContent2).toBe(finalContent);
  });

  test('should preserve trailing whitespace and newlines', async () => {
    const title = 'Whitespace Test';
    const originalContent = 'Content with trailing spaces   \nAnd trailing newlines\n\n';
    const filePath = await fm.createNote(title, originalContent);
    
    let { content } = await fm.readNote(filePath);
    
    // Update multiple times - trailing whitespace should be preserved
    for (let i = 0; i < 3; i++) {
      await fm.updateNote(filePath, content);
      const { content: updatedContent } = await fm.readNote(filePath);
      expect(updatedContent).toBe(content);
      content = updatedContent;
    }
  });

  test('should handle content that looks like frontmatter', async () => {
    const title = 'Frontmatter-like Content';
    const originalContent = '---\nThis looks like frontmatter\nbut it is content\n---\nMore content';
    const filePath = await fm.createNote(title, originalContent);
    
    let { content } = await fm.readNote(filePath);
    
    // Update multiple times
    for (let i = 0; i < 3; i++) {
      await fm.updateNote(filePath, content);
      const { content: updatedContent } = await fm.readNote(filePath);
      expect(updatedContent).toBe(content);
      content = updatedContent;
    }
  });
});
