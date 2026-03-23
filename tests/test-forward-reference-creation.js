// Test forward reference creation: clicking a link to a non-existent note should create it
const NotesService = require('../src/notesService');
const path = require('path');
const fs = require('fs').promises;

async function test() {
  console.log('\n========== FORWARD REFERENCE CREATION TEST ==========\n');
  
  const testDir = path.join(__dirname, 'test-forward-ref-temp');
  const notesDir = path.join(testDir, 'data', 'notes');
  const indexesDir = path.join(testDir, 'data', 'indexes');
  
  try {
    // Clean up any existing test directory
    await fs.rm(testDir, { recursive: true, force: true });
    
    // Create test directories
    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    
    // Initialize service
    const service = new NotesService({
      notes_directory: notesDir,
      indexes_directory: indexesDir,
      attachments_directory: path.join(testDir, 'data', 'attachments')
    });
    
    await service.initialize();
    
    console.log('Step 1: Create note-a with a link to non-existent note-b');
    const noteA = await service.createNote('note-a', 'This links to [[note-b]] which does not exist yet.');
    console.log('Created note-a:', noteA.slug);
    
    // Check linkStats
    let stats = service.indexManager.getLinkStats();
    console.log('\nLinkStats after creating note-a:');
    console.log('  note-a:', stats['note-a']);
    console.log('  note-b:', stats['note-b']);
    
    // Validate - should have warnings but no errors
    let validation = service.indexManager.validateLinkGraph();
    console.log('\nValidation after creating note-a:');
    console.log('  Valid:', validation.valid);
    console.log('  Errors:', validation.errors.length);
    console.log('  Warnings:', validation.warnings.length);
    if (validation.warnings.length > 0) {
      console.log('  Warning messages:', validation.warnings);
    }
    
    console.log('\n' + '='.repeat(60));
    console.log('Step 2: Create note-b (the previously missing note)');
    const noteB = await service.createNote('note-b', 'This is note-b, which was referenced before it existed.');
    console.log('Created note-b:', noteB.slug);
    
    // Check linkStats again
    stats = service.indexManager.getLinkStats();
    console.log('\nLinkStats after creating note-b:');
    console.log('  note-a:', stats['note-a']);
    console.log('  note-b:', stats['note-b']);
    
    // Validate - should have no warnings now
    validation = service.indexManager.validateLinkGraph();
    console.log('\nValidation after creating note-b:');
    console.log('  Valid:', validation.valid);
    console.log('  Errors:', validation.errors.length);
    console.log('  Warnings:', validation.warnings.length);
    
    // Verify the backlink relationship
    console.log('\n' + '='.repeat(60));
    console.log('Verification:');
    console.log('  note-a should link TO note-b:', stats['note-a'].outboundTo.includes('note-b'));
    console.log('  note-b should have backlink FROM note-a:', stats['note-b'].inboundFrom.includes('note-a'));
    
    const success = 
      stats['note-a'].outboundTo.includes('note-b') &&
      stats['note-b'].inboundFrom.includes('note-a') &&
      validation.valid &&
      validation.warnings.length === 0;
    
    console.log('\n' + '='.repeat(60));
    console.log(success ? '✓ TEST PASSED' : '✗ TEST FAILED');
    console.log('='.repeat(60) + '\n');
    
  } catch (error) {
    console.error('Test error:', error);
  } finally {
    // Clean up
    await fs.rm(testDir, { recursive: true, force: true });
  }
}

test();
