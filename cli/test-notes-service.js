#!/usr/bin/env node
/**
 * CLI Tool for testing NotesService functionality
 * Usage: node cli/test-notes-service.js [command] [args...]
 */

const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

// Test directory configuration
const TEST_BASE = path.join(process.cwd(), 'tmp-cli-test');
const TEST_NOTES = path.join(TEST_BASE, 'notes');
const TEST_INDEXES = path.join(TEST_BASE, 'indexes');
const TEST_ATTACHMENTS = path.join(TEST_BASE, 'attachments');

async function setupTestEnvironment() {
  // Clean up and create fresh test directories
  try { await fs.rm(TEST_BASE, { recursive: true, force: true }); } catch(e) {}
  await fs.mkdir(TEST_NOTES, { recursive: true });
  await fs.mkdir(TEST_INDEXES, { recursive: true });
  await fs.mkdir(TEST_ATTACHMENTS, { recursive: true });
  
  const service = new NotesService({
    notes_directory: TEST_NOTES,
    indexes_directory: TEST_INDEXES,
    attachments_directory: TEST_ATTACHMENTS
  });
  
  await service.initialize();
  return service;
}

async function cleanupTestEnvironment() {
  try { await fs.rm(TEST_BASE, { recursive: true, force: true }); } catch(e) {}
}

async function createSampleNotes(service) {
  console.log('Creating sample notes...');
  
  const noteA = await service.createNoteWithSlug('Project Alpha', 'project-alpha', 
    'This is the main project documentation.\n\nKey features:\n- Feature 1\n- Feature 2');
  
  const noteB = await service.createNoteWithSlug('Meeting Notes', 'meeting-notes', 
    'Sprint planning meeting.\n\nDiscussed [[project-alpha]] progress.\nNext meeting: Friday.');
  
  const noteC = await service.createNoteWithSlug('Task List', 'tasks', 
    'TODO:\n- Update [[project-alpha]] documentation\n- Review [[meeting-notes]]\n- Testing');
  
  const noteD = await service.createNoteWithSlug('Random Thoughts', 'thoughts', 
    'Some random thoughts about project management and development lifecycle.');
  
  console.log(`Created ${[noteA, noteB, noteC, noteD].length} sample notes`);
  return { noteA, noteB, noteC, noteD };
}

async function testSpaceIssue(service) {
  console.log('\n=== Testing Space Issue ===');
  
  const noteA = await service.createNoteWithSlug('Target Note', 'target', 'Original content');
  const noteB = await service.createNoteWithSlug('Linking Note', 'linker', 'This links to [[target]]');
  
  console.log('Initial state:');
  let linkStats = service.getLinkStats();
  console.log(`Target inbound links: ${linkStats['target'].inbound}`);
  
  // Add a space
  await service.updateNote(noteA.path, 'Original content ');
  
  console.log('After adding space:');
  linkStats = service.getLinkStats();
  console.log(`Target inbound links: ${linkStats['target'].inbound}`);
  
  if (linkStats['target'].inbound === 1) {
    console.log('✅ PASS: Backlinks preserved after adding space');
  } else {
    console.log('❌ FAIL: Backlinks lost after adding space');
  }
}

async function benchmarkOperations(service) {
  console.log('\n=== Performance Benchmark ===');
  
  const noteCount = 100;
  console.log(`Creating ${noteCount} notes...`);
  
  const start = Date.now();
  
  for (let i = 0; i < noteCount; i++) {
    await service.createNoteWithSlug(`Note ${i}`, `note-${i}`, 
      `Content for note ${i}.\n\nLinks to [[note-${Math.max(0, i-1)}]] and [[note-${Math.min(noteCount-1, i+1)}]].`);
  }
  
  const createTime = Date.now() - start;
  console.log(`Created ${noteCount} notes in ${createTime}ms (${(createTime/noteCount).toFixed(2)}ms per note)`);
  
  // Test search performance
  const searchStart = Date.now();
  const results = await service.search('content');
  const searchTime = Date.now() - searchStart;
  console.log(`Search completed in ${searchTime}ms, found ${results.contentMatches.length} matches`);
  
  // Test link stats performance
  const linkStart = Date.now();
  const linkStats = service.getLinkStats();
  const linkTime = Date.now() - linkStart;
  console.log(`Link stats calculated in ${linkTime}ms for ${Object.keys(linkStats).length} notes`);
}

async function demonstrateConsistency(service) {
  console.log('\n=== Testing Data Consistency ===');
  
  const notes = await createSampleNotes(service);
  
  console.log('Initial link graph:');
  let linkStats = service.getLinkStats();
  Object.entries(linkStats).forEach(([slug, stats]) => {
    if (stats.inbound > 0 || stats.outbound > 0) {
      console.log(`  ${slug}: ${stats.inbound} inbound, ${stats.outbound} outbound`);
    }
  });
  
  console.log('\nUpdating notes...');
  await service.updateNote(notes.noteB.path, 'Updated meeting notes.\n\nNo longer discusses project-alpha.');
  await service.updateNote(notes.noteC.path, 'Updated tasks:\n- Complete project\n- New task without links');
  
  console.log('Updated link graph:');
  linkStats = service.getLinkStats();
  Object.entries(linkStats).forEach(([slug, stats]) => {
    if (stats.inbound > 0 || stats.outbound > 0) {
      console.log(`  ${slug}: ${stats.inbound} inbound, ${stats.outbound} outbound`);
    }
  });
  
  console.log('\nDeleting a note...');
  await service.deleteNote(notes.noteD.path);
  
  console.log('Final link graph:');
  linkStats = service.getLinkStats();
  Object.entries(linkStats).forEach(([slug, stats]) => {
    if (stats.inbound > 0 || stats.outbound > 0) {
      console.log(`  ${slug}: ${stats.inbound} inbound, ${stats.outbound} outbound`);
    }
  });
}

// CLI command handling
async function main() {
  const command = process.argv[2] || 'help';
  
  switch (command) {
    case 'space-test':
      {
        const service = await setupTestEnvironment();
        await testSpaceIssue(service);
        await cleanupTestEnvironment();
      }
      break;
      
    case 'benchmark':
      {
        const service = await setupTestEnvironment();
        await benchmarkOperations(service);
        await cleanupTestEnvironment();
      }
      break;
      
    case 'consistency':
      {
        const service = await setupTestEnvironment();
        await demonstrateConsistency(service);
        await cleanupTestEnvironment();
      }
      break;
      
    case 'full-test':
      {
        const service = await setupTestEnvironment();
        await createSampleNotes(service);
        await testSpaceIssue(service);
        await demonstrateConsistency(service);
        await cleanupTestEnvironment();
      }
      break;
      
    case 'interactive':
      {
        const service = await setupTestEnvironment();
        console.log('Test environment created at:', TEST_BASE);
        console.log('You can now run operations interactively.');
        console.log('Remember to call cleanupTestEnvironment() when done.');
        
        // Don't cleanup automatically in interactive mode
        global.testService = service;
        global.cleanupTestEnvironment = cleanupTestEnvironment;
      }
      break;
      
    case 'help':
    default:
      console.log('NotesService CLI Test Tool');
      console.log('');
      console.log('Commands:');
      console.log('  space-test    - Test the space issue fix');
      console.log('  benchmark     - Run performance benchmarks');
      console.log('  consistency   - Test data consistency');
      console.log('  full-test     - Run all tests');
      console.log('  interactive   - Set up test environment for manual testing');
      console.log('  help          - Show this help');
      break;
  }
}

if (require.main === module) {
  main().catch(console.error);
}

module.exports = {
  setupTestEnvironment,
  cleanupTestEnvironment,
  createSampleNotes,
  testSpaceIssue,
  benchmarkOperations,
  demonstrateConsistency
};
