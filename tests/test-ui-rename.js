const { app, BrowserWindow } = require('electron');
const path = require('path');

// This test opens the application and tests the rename button programmatically

let testWindow;

async function runUITest() {
  console.log('=== Testing UI Rename Button ===');
  
  // Wait for app to be ready
  await app.whenReady();
  
  // Get the main window (assuming it's already created)
  const windows = BrowserWindow.getAllWindows();
  if (windows.length === 0) {
    console.log('No windows found. Please start the app first.');
    return;
  }
  
  testWindow = windows[0];
  
  try {
    console.log('1. Getting current UI state...');
    const initialState = await testWindow.webContents.executeJavaScript(`
      (function() {
        const renameBtn = document.getElementById('renameBtn');
        const currentPath = window.currentPath;
        const noteTitle = document.getElementById('noteTitle').textContent;
        
        return {
          renameBtnExists: !!renameBtn,
          renameBtnDisabled: renameBtn ? renameBtn.disabled : null,
          renameBtnText: renameBtn ? renameBtn.textContent : null,
          currentPath: currentPath,
          noteTitle: noteTitle,
          hasNotes: document.querySelectorAll('#noteList button').length
        };
      })()
    `);
    
    console.log('   Initial state:', initialState);
    
    if (!initialState.renameBtnExists) {
      console.log('✗ Rename button not found in DOM!');
      return;
    }
    
    if (initialState.hasNotes === 0) {
      console.log('2. No notes found. Creating a test note...');
      
      await testWindow.webContents.executeJavaScript(`
        (function() {
          const titleInput = document.getElementById('newNoteTitle');
          const createBtn = document.getElementById('createNoteBtn');
          
          if (titleInput && createBtn) {
            titleInput.value = 'Test Note for Rename';
            createBtn.click();
          }
        })()
      `);
      
      // Wait for note creation
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    console.log('3. Opening first note...');
    await testWindow.webContents.executeJavaScript(`
      (function() {
        const firstNoteBtn = document.querySelector('#noteList button');
        if (firstNoteBtn) {
          firstNoteBtn.click();
        }
      })()
    `);
    
    // Wait for note to load
    await new Promise(resolve => setTimeout(resolve, 500));
    
    console.log('4. Checking rename button state after opening note...');
    const afterOpenState = await testWindow.webContents.executeJavaScript(`
      (function() {
        const renameBtn = document.getElementById('renameBtn');
        const currentPath = window.currentPath;
        const noteTitle = document.getElementById('noteTitle').textContent;
        
        return {
          renameBtnDisabled: renameBtn ? renameBtn.disabled : null,
          renameBtnText: renameBtn ? renameBtn.textContent : null,
          currentPath: currentPath,
          noteTitle: noteTitle,
          editorDisabled: document.getElementById('editor').disabled
        };
      })()
    `);
    
    console.log('   After opening note:', afterOpenState);
    
    if (afterOpenState.renameBtnDisabled) {
      console.log('✗ Rename button is still disabled after opening note!');
      return;
    }
    
    console.log('5. Testing rename button click...');
    const renameResult = await testWindow.webContents.executeJavaScript(`
      (function() {
        return new Promise((resolve) => {
          const originalPrompt = window.prompt;
          
          // Mock prompt to return a new title
          window.prompt = function(message, defaultValue) {
            console.log('Prompt called:', message, defaultValue);
            return 'Renamed Test Note';
          };
          
          const renameBtn = document.getElementById('renameBtn');
          if (!renameBtn) {
            resolve({ error: 'Rename button not found' });
            return;
          }
          
          // Add a temporary event listener to track the click
          const originalOnClick = renameBtn.onclick;
          renameBtn.onclick = async function(e) {
            console.log('Rename button clicked!');
            try {
              const result = await originalOnClick.call(this, e);
              resolve({ success: true, result: result });
            } catch (error) {
              resolve({ error: error.message });
            } finally {
              // Restore original prompt
              window.prompt = originalPrompt;
            }
          };
          
          // Click the button
          renameBtn.click();
          
          // Fallback timeout
          setTimeout(() => {
            window.prompt = originalPrompt;
            resolve({ error: 'Rename operation timed out' });
          }, 5000);
        });
      })()
    `);
    
    console.log('   Rename result:', renameResult);
    
    if (renameResult.success) {
      console.log('✓ Rename button is working correctly!');
      
      // Check if the title was actually updated
      const finalState = await testWindow.webContents.executeJavaScript(`
        (function() {
          return {
            noteTitle: document.getElementById('noteTitle').textContent,
            currentPath: window.currentPath
          };
        })()
      `);
      
      console.log('   Final state:', finalState);
      
      if (finalState.noteTitle.includes('Renamed')) {
        console.log('✓ Note title was successfully updated in UI!');
      } else {
        console.log('? Note title may not have been updated in UI');
      }
      
    } else {
      console.log('✗ Rename button test failed:', renameResult.error);
    }
    
    console.log('\n=== UI Rename Test Complete ===');
    
  } catch (error) {
    console.error('UI test error:', error);
  }
}

// Only run this test if we're not the main module
if (require.main === module) {
  console.log('This test should be run while the main app is already running.');
  console.log('Start the app with "npm start" first, then run this test in a separate terminal.');
} else {
  module.exports = runUITest;
}
