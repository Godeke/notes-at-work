/**
 * UI Test Script for Backlink Issue
 * 
 * This script should be pasted into the browser console of the running Electron app
 * to test the backlink behavior with actual UI interactions.
 */

(async function runBacklinkUITest() {
  const testLog = [];
  
  function log(message, data = {}) {
    const timestamp = new Date().toISOString();
    const logEntry = { timestamp, message, data };
    testLog.push(logEntry);
    console.log(`[UI-TEST ${timestamp}] ${message}`, data);
  }
  
  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  try {
    log('🚀 Starting comprehensive backlink UI test...');
    
    // Step 1: Get initial application state
    log('📊 Getting initial state...');
    const initialState = await window.api.uiGetState();
    log('Initial state captured', {
      currentPath: initialState.currentPath,
      linkStatsKeys: initialState.linkStatsKeys,
      editorDisabled: initialState.editorDisabled
    });
    
    // Step 2: Open third-note (which should have backlinks from second-note)
    log('📖 Opening third-note...');
    const openResult = await window.api.uiOpenNote('third-note');
    
    if (openResult.error) {
      throw new Error(`Failed to open third-note: ${openResult.error}`);
    }
    
    log('Successfully opened third-note', openResult);
    
    // Wait for UI to update
    await delay(1000);
    
    // Step 3: Check state after opening
    log('📊 Checking state after opening third-note...');
    const afterOpenState = await window.api.uiGetState();
    log('State after opening', {
      currentPath: afterOpenState.currentPath,
      currentSlug: afterOpenState.currentSlug,
      editorContent: afterOpenState.editorContent?.substring(0, 100) + '...',
      backlinksContent: afterOpenState.backlinksContent,
      backlinksHTML: afterOpenState.backlinksHTML,
      linkStatsForCurrentNote: afterOpenState.linkStatsForCurrentNote
    });
    
    // Step 4: Record initial backlinks state
    const initialBacklinks = {
      content: afterOpenState.backlinksContent,
      html: afterOpenState.backlinksHTML,
      linkStats: afterOpenState.linkStatsForCurrentNote
    };
    
    log('🔗 Initial backlinks state', initialBacklinks);
    
    if (initialBacklinks.content === 'None' || !initialBacklinks.linkStats || initialBacklinks.linkStats.inbound === 0) {
      log('⚠️  WARNING: third-note should have backlinks from second-note, but none found!');
      log('🔧 Trying debug button to refresh linkStats...');
      await window.api.uiClickDebugButton();
      await delay(2000);
      
      const afterDebugState = await window.api.uiGetState();
      log('State after debug button', {
        backlinksContent: afterDebugState.backlinksContent,
        linkStatsForCurrentNote: afterDebugState.linkStatsForCurrentNote
      });
    }
    
    // Step 5: Make an edit to trigger autosave
    log('✏️ Making edit to trigger autosave...');
    const testText = `\\n\\n<!-- UI Test Edit at ${new Date().toISOString()} -->`;
    const editResult = await window.api.uiTypeInEditor(testText, true);
    
    if (editResult.error) {
      throw new Error(`Failed to edit: ${editResult.error}`);
    }
    
    log('Edit made successfully', editResult);
    
    // Step 6: Monitor state during editing
    await delay(500);
    const duringEditState = await window.api.uiGetState();
    log('📊 State during edit (before autosave)', {
      backlinksContent: duringEditState.backlinksContent,
      linkStatsForCurrentNote: duringEditState.linkStatsForCurrentNote
    });
    
    // Step 7: Wait for autosave to complete
    log('💾 Waiting for autosave to complete...');
    const autosaveResult = await window.api.uiWaitForAutosave(15000);
    
    if (autosaveResult.error) {
      log('⚠️ Autosave timeout or error', autosaveResult);
    } else {
      log('Autosave completed', autosaveResult);
    }
    
    // Step 8: Check state after autosave
    log('📊 Checking state after autosave...');
    const afterSaveState = await window.api.uiGetState();
    log('State after autosave', {
      currentPath: afterSaveState.currentPath,
      backlinksContent: afterSaveState.backlinksContent,
      backlinksHTML: afterSaveState.backlinksHTML,
      linkStatsForCurrentNote: afterSaveState.linkStatsForCurrentNote
    });
    
    // Step 9: Compare before and after states
    const finalBacklinks = {
      content: afterSaveState.backlinksContent,
      html: afterSaveState.backlinksHTML,
      linkStats: afterSaveState.linkStatsForCurrentNote
    };
    
    log('🔍 COMPARISON ANALYSIS');
    log('Before edit:', initialBacklinks);
    log('After autosave:', finalBacklinks);
    
    // Determine if the issue occurred
    const backlinksBefore = initialBacklinks.linkStats?.inbound || 0;
    const backlinksAfter = finalBacklinks.linkStats?.inbound || 0;
    
    if (backlinksBefore > 0 && backlinksAfter === 0) {
      log('🚨 BUG REPRODUCED! Backlinks disappeared after autosave!');
      log('Details:', {
        inboundBefore: backlinksBefore,
        inboundFromBefore: initialBacklinks.linkStats?.inboundFrom,
        inboundAfter: backlinksAfter,
        inboundFromAfter: finalBacklinks.linkStats?.inboundFrom,
        contentBefore: initialBacklinks.content,
        contentAfter: finalBacklinks.content
      });
    } else if (backlinksBefore === backlinksAfter && backlinksBefore > 0) {
      log('✅ BACKLINKS PRESERVED! No issue detected.');
    } else {
      log('🤔 UNCLEAR RESULT', {
        backlinksBefore,
        backlinksAfter,
        initialContent: initialBacklinks.content,
        finalContent: finalBacklinks.content
      });
    }
    
    // Step 10: Get debug logs for analysis
    log('📋 Collecting debug logs...');
    const debugLogs = await window.api.uiGetDebugLogs(30);
    log('Recent debug logs collected', { count: debugLogs.logs?.length });
    
    if (debugLogs.logs) {
      log('🔍 Key debug log entries:');
      debugLogs.logs.forEach((logEntry, index) => {
        if (logEntry.includes('linkStats') || logEntry.includes('backlink') || logEntry.includes('autosave')) {
          log(`  ${index}: ${logEntry}`);
        }
      });
    }
    
    // Step 11: Try recovery if issue occurred
    if (backlinksBefore > 0 && backlinksAfter === 0) {
      log('🔧 Attempting recovery with debug button...');
      await window.api.uiClickDebugButton();
      await delay(2000);
      
      const recoveryState = await window.api.uiGetState();
      log('State after recovery attempt', {
        backlinksContent: recoveryState.backlinksContent,
        linkStatsForCurrentNote: recoveryState.linkStatsForCurrentNote
      });
      
      if (recoveryState.linkStatsForCurrentNote?.inbound > 0) {
        log('✅ Recovery successful! Debug button restored backlinks.');
      } else {
        log('❌ Recovery failed. Issue persists.');
      }
    }
    
    log('🏁 Test completed successfully!');
    
    // Return summary
    return {
      success: true,
      testLog,
      summary: {
        bugReproduced: backlinksBefore > 0 && backlinksAfter === 0,
        backlinksBefore,
        backlinksAfter,
        initialBacklinks,
        finalBacklinks
      }
    };
    
  } catch (error) {
    log('💥 Test failed with error', { 
      error: error.message, 
      stack: error.stack 
    });
    
    return {
      success: false,
      error: error.message,
      testLog
    };
  }
})();
