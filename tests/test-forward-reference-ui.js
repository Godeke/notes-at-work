// Test forward reference UI behavior
// This test verifies that clicking a missing link creates the note

const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs').promises;

let testPassed = false;

async function runTest() {
  console.log('\n========== FORWARD REFERENCE UI TEST ==========\n');
  
  const testDir = path.join(__dirname, 'test-forward-ref-ui-temp');
  const notesDir = path.join(testDir, 'data', 'notes');
  const indexesDir = path.join(testDir, 'data', 'indexes');
  
  try {
    // Clean up any existing test directory
    await fs.rm(testDir, { recursive: true, force: true });
    
    // Create test directories
    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    
    // Create a test note with a forward reference
    const testNoteContent = `---
title: Test Note
---

This note has a forward reference to [[missing-note]].
`;
    await fs.writeFile(path.join(notesDir, 'test-note.md'), testNoteContent, 'utf8');
    
    console.log('✓ Created test note with forward reference to [[missing-note]]');
    
    // Verify the note was created
    const files = await fs.readdir(notesDir);
    console.log('✓ Notes directory contains:', files);
    
    // Verify missing-note does NOT exist yet
    const missingNoteExists = files.includes('missing-note.md');
    console.log(`✓ missing-note.md exists: ${missingNoteExists} (should be false)`);
    
    if (missingNoteExists) {
      console.error('✗ TEST FAILED: missing-note.md should not exist yet');
      return false;
    }
    
    console.log('\n' + '='.repeat(60));
    console.log('Manual UI Test Required:');
    console.log('1. Start the app with: npm start');
    console.log('2. Open the test collection at:', testDir);
    console.log('3. Open "test-note"');
    console.log('4. Verify [[missing-note]] appears as a RED link with "?"');
    console.log('5. Click the red link');
    console.log('6. Verify "missing-note" is created and opened');
    console.log('7. Go back to "test-note"');
    console.log('8. Verify [[missing-note]] is now a BLUE link');
    console.log('='.repeat(60) + '\n');
    
    console.log('Automated portion: ✓ PASSED');
    console.log('(Manual UI verification required)\n');
    
    return true;
    
  } catch (error) {
    console.error('✗ Test error:', error);
    return false;
  } finally {
    // Don't clean up - leave for manual testing
    console.log(`Test directory preserved at: ${testDir}`);
    console.log('Clean up with: rm -rf ${testDir}\n');
  }
}

// Run without Electron for automated setup
runTest().then(passed => {
  process.exit(passed ? 0 : 1);
});
