const fs = require('fs');
const path = require('path');

console.log('=== UI Test Runner for Backlink Issue ===');
console.log();
console.log('This test runner will help you test the backlink issue with the actual UI.');
console.log();
console.log('SETUP INSTRUCTIONS:');
console.log('1. Make sure the Electron app is running (npm start)');
console.log('2. Open the Developer Tools (F12) in the Electron app');
console.log('3. Go to the Console tab');
console.log('4. Copy and paste the test script below into the console');
console.log('5. Press Enter to run the test');
console.log();
console.log('The test will:');
console.log('- Open third-note');
console.log('- Check initial backlinks (should show "second-note")');
console.log('- Make a small edit');
console.log('- Wait for autosave');
console.log('- Check if backlinks disappear');
console.log('- Attempt recovery if needed');
console.log();

// Read the test script
const testScript = fs.readFileSync(path.join(__dirname, 'ui-test-script.js'), 'utf8');

console.log('='.repeat(80));
console.log('TEST SCRIPT (copy and paste this into the Electron app console):');
console.log('='.repeat(80));
console.log();
console.log(testScript);
console.log();
console.log('='.repeat(80));
console.log();
console.log('ALTERNATIVE: You can also run this manually:');
console.log('1. Open third-note in the app');
console.log('2. Check that backlinks panel shows "second-note"');
console.log('3. Type some text in the editor');
console.log('4. Wait for autosave to complete (status changes to "Saved")');
console.log('5. Check if backlinks panel now shows "None"');
console.log('6. If backlinks disappeared, click the debug button (🔧) to recover');
console.log();
console.log('WHAT TO LOOK FOR:');
console.log('- Initial backlinks: Should show "second-note"');
console.log('- After editing + autosave: Backlinks should still show "second-note"');
console.log('- If backlinks disappear, that confirms the bug');
console.log('- The debug button should restore them');
console.log();
console.log('Please run the test and report the results!');
