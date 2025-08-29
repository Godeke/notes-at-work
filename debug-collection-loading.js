// Debug script to investigate collection loading issues
const path = require('path');
const fs = require('fs').promises;
const NotesService = require('./src/notesService');
const ConfigManager = require('./src/configManager');

async function debugCollectionLoading() {
  console.log('=== DEBUG COLLECTION LOADING ===');
  
  const configManager = new ConfigManager();
  console.log('Config path being used:', configManager.configPath);
  
  // Check if the config file exists
  try {
    const stats = await fs.stat(configManager.configPath);
    console.log('Config file exists:', stats.isFile());
    console.log('Config file size:', stats.size);
  } catch (error) {
    console.log('Config file access error:', error.message);
  }
  
  await configManager.loadConfig();
  
  const currentCollection = configManager.getCurrentCollection();
  console.log('Current collection:', currentCollection);
  
  if (currentCollection) {
    console.log('\n=== COLLECTION VALIDATION ===');
    const validation = await configManager.validateCollection(currentCollection);
    console.log('Validation result:', validation);
    
    if (validation.valid) {
      console.log('\n=== COLLECTION PATHS ===');
      const collectionPaths = configManager.getCollectionPaths(currentCollection);
      console.log('Collection paths:', collectionPaths);
      
      console.log('\n=== DIRECTORY CONTENTS ===');
      try {
        const notesDir = collectionPaths.notes_directory;
        console.log('Notes directory:', notesDir);
        
        const stats = await fs.stat(notesDir);
        console.log('Notes directory exists:', stats.isDirectory());
        
        const files = await fs.readdir(notesDir);
        console.log('Files in notes directory:', files);
        
        // Check for .md files specifically
        const mdFiles = files.filter(f => f.endsWith('.md'));
        console.log('Markdown files found:', mdFiles);
        
        if (mdFiles.length > 0) {
          console.log('\n=== SAMPLE FILE CONTENT ===');
          const sampleFile = path.join(notesDir, mdFiles[0]);
          const content = await fs.readFile(sampleFile, 'utf8');
          console.log(`Content of ${mdFiles[0]}:`, content.substring(0, 200) + '...');
        }
        
      } catch (error) {
        console.error('Error accessing notes directory:', error);
      }
      
      console.log('\n=== NOTES SERVICE INITIALIZATION ===');
      try {
        const notesService = new NotesService(collectionPaths);
        console.log('NotesService created');
        
        await notesService.initialize();
        console.log('NotesService initialized');
        
        console.log('\n=== INDEX MANAGER STATE ===');
        console.log('Title Index:', Object.keys(notesService.indexManager.titleIndex));
        console.log('Link Stats:', Object.keys(notesService.indexManager.getLinkStats()));
        
        console.log('\n=== LIST NOTES RESULT ===');
        const result = await notesService.listNotes();
        console.log('Notes found:', result.notes.length);
        console.log('Notes list:', result.notes);
        console.log('Link stats keys:', Object.keys(result.linkStats));
        
      } catch (error) {
        console.error('Error with NotesService:', error);
      }
    }
  }
  
  console.log('\n=== CONFIG MANAGER STATE ===');
  console.log('Recent collections:', configManager.getRecentCollections());
}

debugCollectionLoading().catch(console.error);
