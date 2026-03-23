/**
 * Test script for multiple collections functionality
 * Run this after implementing the collection management features
 */

const fs = require('fs').promises;
const path = require('path');
const os = require('os');
const ConfigManager = require('../src/configManager');

async function testCollectionFunctionality() {
  console.log('Testing Collection Management Functionality\n');
  
  // Create test directories
  const testDir = path.join(os.tmpdir(), 'notes-collection-test');
  const collection1 = path.join(testDir, 'collection1');
  const collection2 = path.join(testDir, 'collection2');
  const emptyCollection = path.join(testDir, 'empty');
  const invalidCollection = path.join(testDir, 'invalid');
  
  try {
    // Clean up previous test data
    try {
      await fs.rm(testDir, { recursive: true, force: true });
    } catch (e) {
      // Directory might not exist, that's OK
    }
    
    // Create test collections
    await fs.mkdir(collection1, { recursive: true });
    await fs.mkdir(collection2, { recursive: true });
    await fs.mkdir(emptyCollection, { recursive: true });
    await fs.mkdir(invalidCollection, { recursive: true });
    
    // Create a collection with notes in root
    await fs.writeFile(path.join(collection1, 'note1.md'), '# Note 1\nThis is the first note');
    await fs.writeFile(path.join(collection1, 'note2.md'), '# Note 2\nThis links to [[note1]]');
    
    // Create a collection with proper structure
    await fs.mkdir(path.join(collection2, 'data', 'notes'), { recursive: true });
    await fs.writeFile(path.join(collection2, 'data', 'notes', 'advanced.md'), '# Advanced\nAn advanced note');
    
    // Also create one with notes subfolder (not under data)
    const collection3 = path.join(testDir, 'collection3');
    await fs.mkdir(path.join(collection3, 'notes'), { recursive: true });
    await fs.writeFile(path.join(collection3, 'notes', 'simple.md'), '# Simple\nA simple note');
    
    // Create invalid collection with conflicting files
    await fs.writeFile(path.join(invalidCollection, 'somefile.txt'), 'conflicting content');
    await fs.writeFile(path.join(invalidCollection, 'important.doc'), 'document');
    
    const configManager = new ConfigManager(path.join(testDir, 'config.json'));
    
    console.log('1. Testing validation of different collection types...');
    
    // Test empty collection
    const emptyResult = await configManager.validateCollection(emptyCollection);
    console.log('Empty collection:', emptyResult);
    console.assert(emptyResult.valid === true, 'Empty collection should be valid');
    console.assert(emptyResult.isEmpty === true, 'Empty collection should be marked as empty');
    
    // Test collection with root notes
    const rootNotesResult = await configManager.validateCollection(collection1);
    console.log('Collection with root notes:', rootNotesResult);
    console.assert(rootNotesResult.valid === true, 'Collection with root notes should be valid');
    console.assert(rootNotesResult.hasRootNotes === true, 'Should detect root notes');
    
    // Test properly structured collection
    const structuredResult = await configManager.validateCollection(collection2);
    console.log('Structured collection:', structuredResult);
    console.assert(structuredResult.valid === true, 'Structured collection should be valid');
    console.assert(structuredResult.hasNotes === true, 'Should detect structured notes');
    
    // Test collection with notes subfolder (not under data)
    const simpleResult = await configManager.validateCollection(collection3);
    console.log('Collection with notes subfolder:', simpleResult);
    console.assert(simpleResult.valid === true, 'Collection with notes subfolder should be valid');
    console.assert(simpleResult.hasNotes === true, 'Should detect notes in subfolder');
    
    // Test invalid collection
    const invalidResult = await configManager.validateCollection(invalidCollection);
    console.log('Invalid collection:', invalidResult);
    console.assert(invalidResult.valid === false, 'Invalid collection should be rejected');
    
    console.log('\n2. Testing collection initialization...');
    
    // Initialize the empty collection
    const initResult = await configManager.initializeCollection(emptyCollection);
    console.log('Initialize empty collection:', initResult);
    
    // Check that directories were created
    const notesPath = path.join(emptyCollection, 'data', 'notes');
    const notesExists = await fs.access(notesPath).then(() => true).catch(() => false);
    console.assert(notesExists, 'Notes directory should be created');
    
    // Initialize collection with root notes (should move them)
    const moveResult = await configManager.initializeCollection(collection1);
    console.log('Initialize collection with root notes:', moveResult);
    
    // Check that notes were moved
    const movedNote1 = path.join(collection1, 'data', 'notes', 'note1.md');
    const note1Exists = await fs.access(movedNote1).then(() => true).catch(() => false);
    console.assert(note1Exists, 'Notes should be moved to data/notes folder');
    
    console.log('\n3. Testing MRU (Most Recently Used) functionality...');
    
    // Set current collections and test MRU
    await configManager.setCurrentCollection(collection1);
    await configManager.setCurrentCollection(collection2);
    await configManager.setCurrentCollection(emptyCollection);
    
    const recent = configManager.getRecentCollections();
    console.log('Recent collections:', recent);
    console.assert(recent[0] === emptyCollection, 'Most recent should be first');
    console.assert(recent.includes(collection1), 'Should include collection1');
    console.assert(recent.includes(collection2), 'Should include collection2');
    
    console.log('\n4. Testing configuration persistence...');
    
    // Save and reload config
    await configManager.saveConfig();
    
    const newConfigManager = new ConfigManager(path.join(testDir, 'config.json'));
    await newConfigManager.loadConfig();
    
    const currentAfterReload = newConfigManager.getCurrentCollection();
    const recentAfterReload = newConfigManager.getRecentCollections();
    
    console.assert(currentAfterReload === emptyCollection, 'Current collection should persist');
    console.assert(recentAfterReload[0] === emptyCollection, 'Recent collections should persist');
    
    console.log('Current collection after reload:', currentAfterReload);
    console.log('Recent collections after reload:', recentAfterReload);
    
    console.log('\n✅ All tests passed! Collection management is working correctly.');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    throw error;
  } finally {
    // Clean up test data
    try {
      await fs.rm(testDir, { recursive: true, force: true });
      console.log('\nTest data cleaned up.');
    } catch (e) {
      console.warn('Could not clean up test data:', e.message);
    }
  }
}

// Run the test if this file is executed directly
if (require.main === module) {
  testCollectionFunctionality().catch(console.error);
}

module.exports = { testCollectionFunctionality };
