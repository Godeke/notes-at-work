const { spawn } = require('child_process');
const path = require('path');

class UIAutomation {
  constructor() {
    this.electronProcess = null;
    this.apiReady = false;
  }

  async startApp() {
    console.log('Starting Electron app...');
    
    return new Promise((resolve, reject) => {
      this.electronProcess = spawn('npm', ['start'], {
        cwd: process.cwd(),
        stdio: ['inherit', 'pipe', 'pipe'],
        shell: true
      });

      let output = '';
      this.electronProcess.stdout.on('data', (data) => {
        output += data.toString();
        console.log('STDOUT:', data.toString().trim());
      });

      this.electronProcess.stderr.on('data', (data) => {
        output += data.toString();
        console.log('STDERR:', data.toString().trim());
      });

      // Give the app some time to start
      setTimeout(() => {
        if (!this.electronProcess.killed) {
          this.apiReady = true;
          resolve();
        } else {
          reject(new Error('Electron process died during startup'));
        }
      }, 3000);

      this.electronProcess.on('exit', (code) => {
        console.log('Electron process exited with code:', code);
        this.apiReady = false;
      });
    });
  }

  async stopApp() {
    if (this.electronProcess && !this.electronProcess.killed) {
      console.log('Stopping Electron app...');
      this.electronProcess.kill('SIGTERM');
      
      // Force kill after 5 seconds if it doesn't exit gracefully
      setTimeout(() => {
        if (!this.electronProcess.killed) {
          console.log('Force killing Electron app...');
          this.electronProcess.kill('SIGKILL');
        }
      }, 5000);
      
      this.apiReady = false;
    }
  }

  async callAPI(method, ...args) {
    if (!this.apiReady) {
      throw new Error('Electron app not ready');
    }

    // Since we can't directly call the API from here, we'll use a different approach
    // We'll create a helper script that the Electron app can execute
    const script = `
      (async function() {
        try {
          if (typeof window.api === 'undefined') {
            return { error: 'API not available' };
          }
          const result = await window.api.${method}(${args.map(arg => JSON.stringify(arg)).join(', ')});
          return { success: true, result: result };
        } catch (error) {
          return { error: error.message };
        }
      })()
    `;

    // This is a simplified version - in practice we'd need a more sophisticated
    // communication mechanism between the test and the Electron app
    return { error: 'Direct API calls not implemented in this version' };
  }
}

// Helper function to create a test that communicates with the running app
// via a file-based protocol or WebSocket
async function createUITest() {
  console.log('=== UI Automation Test for Backlink Issue ===');
  
  const automation = new UIAutomation();
  
  try {
    await automation.startApp();
    
    // Wait a bit more for the app to fully load
    console.log('Waiting for app to fully initialize...');
    await new Promise(resolve => setTimeout(resolve, 5000));
    
    console.log('App should now be running. Please manually:');
    console.log('1. Open the third-note');
    console.log('2. Check that backlinks show "second-note"');
    console.log('3. Make a small edit (add some text)');
    console.log('4. Wait for autosave to complete');
    console.log('5. Check if backlinks disappear');
    console.log('6. Press the debug button (🔧) if needed');
    console.log('7. Check the console logs in the app');
    
    console.log('\\nThe app will stay open for 60 seconds for manual testing...');
    await new Promise(resolve => setTimeout(resolve, 60000));
    
  } catch (error) {
    console.error('Test failed:', error.message);
  } finally {
    await automation.stopApp();
    console.log('Test completed.');
  }
}

// Advanced version that creates a communication bridge
async function createAdvancedUITest() {
  console.log('=== Advanced UI Test with Communication Bridge ===');
  
  // We'll create a simple HTTP server that the Electron app can call
  const http = require('http');
  const testResults = [];
  
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/test-log') {
      let body = '';
      req.on('data', chunk => {
        body += chunk.toString();
      });
      req.on('end', () => {
        try {
          const data = JSON.parse(body);
          testResults.push({ timestamp: new Date(), ...data });
          console.log('TEST LOG:', data);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: error.message }));
        }
      });
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  
  server.listen(12345, () => {
    console.log('Test server listening on port 12345');
  });
  
  console.log('\\nTo use this test:');
  console.log('1. Start the app manually with: npm start');
  console.log('2. Open browser console in the Electron app');
  console.log('3. Run this test script in the console:');
  console.log(`
// Test script to run in Electron app console:
(async function runBacklinkTest() {
  const log = (message, data = {}) => {
    console.log('TEST:', message, data);
    fetch('http://localhost:12345/test-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, data })
    }).catch(e => console.error('Failed to send test log:', e));
  };
  
  try {
    log('Starting backlink test...');
    
    // Get initial state
    const initialState = await window.api.uiGetState();
    log('Initial state:', initialState);
    
    // Open third-note
    log('Opening third-note...');
    const openResult = await window.api.uiOpenNote('third-note');
    log('Open result:', openResult);
    
    // Wait a moment
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    // Get state after opening
    const afterOpenState = await window.api.uiGetState();
    log('State after opening third-note:', afterOpenState);
    
    // Check initial backlinks
    log('Initial backlinks:', { 
      content: afterOpenState.backlinksContent,
      linkStats: afterOpenState.linkStatsForCurrentNote 
    });
    
    // Make an edit
    log('Making edit...');
    const editResult = await window.api.uiTypeInEditor('\\n\\nTest edit at ' + new Date().toISOString());
    log('Edit result:', editResult);
    
    // Wait for autosave
    log('Waiting for autosave...');
    const autosaveResult = await window.api.uiWaitForAutosave(10000);
    log('Autosave result:', autosaveResult);
    
    // Get final state
    const finalState = await window.api.uiGetState();
    log('Final state:', finalState);
    
    // Check final backlinks
    log('Final backlinks:', { 
      content: finalState.backlinksContent,
      linkStats: finalState.linkStatsForCurrentNote 
    });
    
    // Get recent debug logs
    const debugLogs = await window.api.uiGetDebugLogs(20);
    log('Recent debug logs:', debugLogs);
    
    log('Test completed!');
    
  } catch (error) {
    log('Test failed:', { error: error.message, stack: error.stack });
  }
})();
  `);
  
  // Keep the server running
  console.log('\\nTest server will run for 5 minutes...');
  setTimeout(() => {
    server.close();
    console.log('\\nTest server closed. Results collected:');
    testResults.forEach((result, index) => {
      console.log(`${index + 1}. [${result.timestamp.toISOString()}] ${result.message}`);
      if (result.data && Object.keys(result.data).length > 0) {
        console.log('   Data:', JSON.stringify(result.data, null, 2));
      }
    });
  }, 300000); // 5 minutes
}

// Choose which test to run
if (process.argv.includes('--advanced')) {
  createAdvancedUITest();
} else {
  createUITest();
}
