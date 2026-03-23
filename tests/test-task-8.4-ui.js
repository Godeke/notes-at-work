/**
 * Task 8.4: Test UI with simplified code
 * 
 * This script tests the following requirements:
 * - Manually test note editing preserves backlinks in UI
 * - Manually test autosave updates backlinks correctly
 * - Manually test note creation updates backlinks
 * - Verify no console errors or warnings
 * 
 * Requirements: 6.1, 6.2, 6.3, 6.4, 6.5
 */

const fs = require('fs');
const path = require('path');

console.log('=== Task 8.4: UI Testing with Simplified Code ===\n');

// Check that the simplified renderer.js exists and doesn't have the old defensive code
function checkSimplifiedCode() {
  console.log('1. Verifying simplified code...');
  
  const rendererPath = path.join(__dirname, '..', 'renderer', 'renderer.js');
  const rendererContent = fs.readFileSync(rendererPath, 'utf8');
  
  const checks = [
    {
      name: 'linkStatsBackup removed',
      pattern: /linkStatsBackup/,
      shouldExist: false,
      requirement: '6.1'
    },
    {
      name: 'validateLinkStats removed',
      pattern: /function validateLinkStats/,
      shouldExist: false,
      requirement: '6.2'
    },
    {
      name: 'emergencyRefreshLinkStats removed',
      pattern: /emergencyRefreshLinkStats/,
      shouldExist: false,
      requirement: '6.3'
    },
    {
      name: 'Trust backend linkStats directly in runAutosave',
      pattern: /updateGlobalLinkStats\(res\.linkStats\);\s*log\(`runAutosave: linkStats updated from backend`\)/,
      shouldExist: true,
      requirement: '6.4'
    },
    {
      name: 'Trust backend linkStats directly in saveBtn.onclick',
      pattern: /linkStats = res\.linkStats;\s*log\(`Manual save: linkStats updated from backend`\)/,
      shouldExist: true,
      requirement: '6.4'
    },
    {
      name: 'Trust backend linkStats directly in createNoteBtn.onclick',
      pattern: /linkStats = created\.linkStats;\s*log\(`Create note: linkStats updated from backend`\)/,
      shouldExist: true,
      requirement: '6.4'
    },
    {
      name: 'Simplified refreshBacklinksPanel (no backup fallback)',
      pattern: /const inbound = linkStats\[currentSlug\]\.inboundFrom;/,
      shouldExist: true,
      requirement: '6.5'
    }
  ];
  
  let allPassed = true;
  
  checks.forEach(check => {
    const found = check.pattern.test(rendererContent);
    const passed = found === check.shouldExist;
    
    if (passed) {
      console.log(`   ✓ ${check.name} (Req ${check.requirement})`);
    } else {
      console.log(`   ✗ ${check.name} (Req ${check.requirement})`);
      allPassed = false;
    }
  });
  
  if (allPassed) {
    console.log('   ✓ All code simplifications verified!\n');
  } else {
    console.log('   ✗ Some code simplifications are missing!\n');
  }
  
  return allPassed;
}

// Generate manual test instructions
function generateManualTestInstructions() {
  console.log('2. Manual Testing Instructions:\n');
  
  console.log('=== Test 1: Note Editing Preserves Backlinks (Req 6.1, 6.2, 6.3) ===');
  console.log('Prerequisites:');
  console.log('  - Ensure you have test notes with backlinks (e.g., second-note.md links to third-note.md)');
  console.log('  - Run: npm start');
  console.log('');
  console.log('Steps:');
  console.log('  1. Open the Electron app');
  console.log('  2. Click on "third-note" in the note list');
  console.log('  3. Verify the Backlinks panel shows "second-note" (or other notes that link to it)');
  console.log('  4. In the editor, add some text: "Test edit at [current time]"');
  console.log('  5. Wait for autosave to complete (status shows "Saved")');
  console.log('  6. Verify the Backlinks panel STILL shows "second-note"');
  console.log('  7. Open DevTools (Ctrl+Shift+I or Cmd+Option+I)');
  console.log('  8. Check Console tab for any errors or warnings');
  console.log('  9. Look for log messages like:');
  console.log('     - "runAutosave: linkStats updated from backend"');
  console.log('     - "runAutosave: current note (third-note) stats: inbound=1, inboundFrom=[second-note]"');
  console.log('');
  console.log('Expected Results:');
  console.log('  ✓ Backlinks remain visible after autosave');
  console.log('  ✓ No console errors or warnings');
  console.log('  ✓ No references to "backup" or "validation" in logs');
  console.log('  ✓ Logs show backend linkStats being trusted directly');
  console.log('');
  
  console.log('=== Test 2: Autosave Updates Backlinks Correctly (Req 6.4) ===');
  console.log('Steps:');
  console.log('  1. Open "second-note" in the editor');
  console.log('  2. Add a new link to another note: [[first-note]]');
  console.log('  3. Wait for autosave to complete');
  console.log('  4. Click on "first-note" in the note list');
  console.log('  5. Verify the Backlinks panel now shows "second-note"');
  console.log('  6. Check the note list badges - "first-note" should show a badge with count');
  console.log('  7. Check DevTools console for:');
  console.log('     - "runAutosave: linkStats updated from backend"');
  console.log('     - No validation or backup messages');
  console.log('');
  console.log('Expected Results:');
  console.log('  ✓ New backlink appears immediately after autosave');
  console.log('  ✓ Badge counts update correctly');
  console.log('  ✓ No console errors or warnings');
  console.log('');
  
  console.log('=== Test 3: Note Creation Updates Backlinks (Req 6.4) ===');
  console.log('Steps:');
  console.log('  1. In the "New Note Title" field, type: "test-note-' + Date.now() + '"');
  console.log('  2. Click "Create Note"');
  console.log('  3. In the new note, add a link: [[third-note]]');
  console.log('  4. Wait for autosave');
  console.log('  5. Click on "third-note" in the note list');
  console.log('  6. Verify the Backlinks panel shows your new test note');
  console.log('  7. Check DevTools console for:');
  console.log('     - "Create note: linkStats updated from backend"');
  console.log('     - "runAutosave: linkStats updated from backend"');
  console.log('');
  console.log('Expected Results:');
  console.log('  ✓ New note appears in the note list');
  console.log('  ✓ Backlink appears in target note');
  console.log('  ✓ No console errors or warnings');
  console.log('');
  
  console.log('=== Test 4: No Console Errors or Warnings (Req 6.1-6.5) ===');
  console.log('Steps:');
  console.log('  1. Open DevTools Console (Ctrl+Shift+I or Cmd+Option+I)');
  console.log('  2. Clear the console');
  console.log('  3. Perform all the above tests');
  console.log('  4. Review all console messages');
  console.log('');
  console.log('Expected Results:');
  console.log('  ✓ No red error messages');
  console.log('  ✓ No yellow warning messages');
  console.log('  ✓ No messages about "backup", "validation", or "emergency refresh"');
  console.log('  ✓ Only informational logs about normal operations');
  console.log('');
  
  console.log('=== Test 5: Stress Test - Multiple Rapid Edits (Req 6.5) ===');
  console.log('Steps:');
  console.log('  1. Open a note that has backlinks');
  console.log('  2. Make several rapid edits (type, delete, type again)');
  console.log('  3. Wait for all autosaves to complete');
  console.log('  4. Verify backlinks remain stable throughout');
  console.log('  5. Check console for any errors');
  console.log('');
  console.log('Expected Results:');
  console.log('  ✓ Backlinks remain visible and correct');
  console.log('  ✓ No race conditions or flickering');
  console.log('  ✓ No console errors');
  console.log('');
}

// Check if test data exists
function checkTestData() {
  console.log('3. Checking test data...\n');
  
  const notesDir = path.join(__dirname, '..', 'data', 'notes');
  
  if (!fs.existsSync(notesDir)) {
    console.log('   ⚠ Notes directory not found. Creating test notes...\n');
    createTestNotes();
    return;
  }
  
  const notes = fs.readdirSync(notesDir).filter(f => f.endsWith('.md'));
  
  if (notes.length === 0) {
    console.log('   ⚠ No notes found. Creating test notes...\n');
    createTestNotes();
    return;
  }
  
  console.log(`   ✓ Found ${notes.length} existing notes`);
  
  // Check if we have notes with backlinks
  let hasBacklinks = false;
  notes.forEach(note => {
    const content = fs.readFileSync(path.join(notesDir, note), 'utf8');
    if (content.includes('[[')) {
      hasBacklinks = true;
      console.log(`   ✓ ${note} contains wiki-style links`);
    }
  });
  
  if (!hasBacklinks) {
    console.log('   ⚠ No notes with backlinks found. Consider adding some for testing.');
  }
  
  console.log('');
}

// Create test notes if needed
function createTestNotes() {
  const notesDir = path.join(__dirname, '..', 'data', 'notes');
  
  if (!fs.existsSync(notesDir)) {
    fs.mkdirSync(notesDir, { recursive: true });
  }
  
  const testNotes = [
    {
      name: 'first-note.md',
      content: '# First Note\n\nThis is the first test note.\n'
    },
    {
      name: 'second-note.md',
      content: '# Second Note\n\nThis note links to [[third-note]].\n\nIt also mentions [[first-note]].\n'
    },
    {
      name: 'third-note.md',
      content: '# Third Note\n\nThis note is linked to by second-note.\n\nYou can verify this in the Backlinks panel.\n'
    }
  ];
  
  testNotes.forEach(note => {
    const notePath = path.join(notesDir, note.name);
    if (!fs.existsSync(notePath)) {
      fs.writeFileSync(notePath, note.content, 'utf8');
      console.log(`   ✓ Created ${note.name}`);
    }
  });
  
  console.log('   ✓ Test notes created successfully\n');
}

// Generate automated test checklist
function generateTestChecklist() {
  console.log('4. Automated Test Checklist:\n');
  
  const checklist = [
    {
      id: 'CHECK-1',
      description: 'Code simplification verified',
      requirement: '6.1, 6.2, 6.3, 6.4, 6.5',
      automated: true
    },
    {
      id: 'CHECK-2',
      description: 'Note editing preserves backlinks in UI',
      requirement: '6.1, 6.2, 6.3',
      automated: false,
      manual: true
    },
    {
      id: 'CHECK-3',
      description: 'Autosave updates backlinks correctly',
      requirement: '6.4',
      automated: false,
      manual: true
    },
    {
      id: 'CHECK-4',
      description: 'Note creation updates backlinks',
      requirement: '6.4',
      automated: false,
      manual: true
    },
    {
      id: 'CHECK-5',
      description: 'No console errors or warnings',
      requirement: '6.1, 6.2, 6.3, 6.4, 6.5',
      automated: false,
      manual: true
    },
    {
      id: 'CHECK-6',
      description: 'No references to backup/validation in logs',
      requirement: '6.1, 6.2, 6.3',
      automated: false,
      manual: true
    },
    {
      id: 'CHECK-7',
      description: 'Backend linkStats trusted directly',
      requirement: '6.4, 6.5',
      automated: false,
      manual: true
    }
  ];
  
  console.log('Test Checklist:');
  checklist.forEach(check => {
    const status = check.automated ? '✓ AUTOMATED' : '⚠ MANUAL';
    console.log(`   [${check.id}] ${check.description}`);
    console.log(`           Status: ${status}`);
    console.log(`           Requirements: ${check.requirement}`);
    console.log('');
  });
}

// Main execution
function main() {
  console.log('This script helps verify Task 8.4: Test UI with simplified code\n');
  console.log('The simplified code removes defensive backup and validation logic,');
  console.log('trusting the backend to provide reliable linkStats.\n');
  console.log('='.repeat(70) + '\n');
  
  // Run automated checks
  const codeVerified = checkSimplifiedCode();
  
  // Check test data
  checkTestData();
  
  // Generate manual test instructions
  generateManualTestInstructions();
  
  // Generate checklist
  generateTestChecklist();
  
  // Summary
  console.log('='.repeat(70));
  console.log('\n5. Summary:\n');
  
  if (codeVerified) {
    console.log('   ✓ Code simplification verified automatically');
  } else {
    console.log('   ✗ Code simplification verification failed');
    console.log('   → Review the renderer.js file to ensure all defensive code is removed');
  }
  
  console.log('   ⚠ Manual testing required for UI behavior verification');
  console.log('   → Follow the manual test instructions above');
  console.log('   → Run: npm start');
  console.log('   → Open DevTools and monitor console output');
  console.log('   → Verify backlinks remain stable during edits');
  console.log('');
  console.log('Expected Outcome:');
  console.log('   - Backlinks remain visible and correct after edits');
  console.log('   - No console errors or warnings');
  console.log('   - No defensive backup/validation logic in logs');
  console.log('   - Backend linkStats trusted directly');
  console.log('');
  console.log('If any issues are found:');
  console.log('   1. Check the backend implementation (IndexManager, NotesService)');
  console.log('   2. Verify property-based tests are passing');
  console.log('   3. Review logs for any corruption or validation failures');
  console.log('');
  console.log('='.repeat(70));
  console.log('\nTask 8.4 verification script completed.');
  console.log('Please perform manual testing as described above.\n');
}

// Run the script
main();
