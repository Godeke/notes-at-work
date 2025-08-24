const { spawn } = require('child_process');
const fs = require('fs').promises;
const path = require('path');

async function testElectronAutosave() {
  console.log('=== Testing Electron Auto-save Behavior ===');
  
  // First, let's check the current log content
  const logPath = path.join(process.cwd(), 'logs', 'app.log');
  
  try {
    console.log('1. Clearing existing logs...');
    await fs.writeFile(logPath, '');
    console.log('   Logs cleared');
  } catch (error) {
    console.log(`   Could not clear logs: ${error.message}`);
  }
  
  console.log('\\n2. Starting Electron app in background...');
  const electron = spawn('npm', ['start'], {
    stdio: 'pipe',
    shell: true
  });
  
  // Give the app time to start
  await new Promise(resolve => setTimeout(resolve, 3000));
  
  console.log('\\n3. Waiting for app to initialize...');
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  // Read initial logs
  try {
    const initialLogs = await fs.readFile(logPath, 'utf-8');
    console.log('\\n4. Initial app logs:');
    const logLines = initialLogs.split('\\n').filter(line => line.trim()).slice(-10);
    logLines.forEach(line => console.log(`   ${line}`));
    
    // Look for initialization success
    const hasInitialized = initialLogs.includes('loaded') || initialLogs.includes('initialized');
    console.log(`\\n   App initialized: ${hasInitialized ? '✅' : '❓'}`);
    
  } catch (error) {
    console.log(`   Could not read initial logs: ${error.message}`);
  }
  
  console.log('\\n5. App should be running. Instructions for manual testing:');
  console.log('   a) Open any note in the Electron app');
  console.log('   b) Check the backlinks panel - note the count and list');
  console.log('   c) Make a small edit to the note (add a character)');
  console.log('   d) Wait for auto-save (should see "Saving..." then "Saved")');
  console.log('   e) Check if backlinks panel clears or maintains data');
  console.log('\\n   The app is running in the background.');
  console.log('   Press Ctrl+C in the app window to close it when testing is complete.');
  
  console.log('\\n6. Monitoring logs for 30 seconds...');
  
  // Monitor logs for a short time
  let lastLogSize = 0;
  for (let i = 0; i < 6; i++) {
    await new Promise(resolve => setTimeout(resolve, 5000));
    
    try {
      const currentLogs = await fs.readFile(logPath, 'utf-8');
      if (currentLogs.length > lastLogSize) {
        const newContent = currentLogs.slice(lastLogSize);
        console.log(`\\n   New log activity (${new Date().toLocaleTimeString()}):`);
        const newLines = newContent.split('\\n').filter(line => line.trim());
        newLines.slice(-5).forEach(line => console.log(`     ${line}`));
        lastLogSize = currentLogs.length;
      }
    } catch (error) {
      console.log(`   Could not read logs: ${error.message}`);
    }
  }
  
  console.log('\\n7. Test completed. Check the Electron app manually.');
  console.log('   If backlinks are clearing during autosave, check the logs for:');
  console.log('   - "validateLinkStats FAIL" messages');
  console.log('   - "runAutosave" sequence messages');
  console.log('   - Any error messages during the save process');
  
  // Don't kill the electron process automatically so user can test
  console.log('\\n   Electron app is still running for manual testing...');
}

testElectronAutosave().catch(console.error);
