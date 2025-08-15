/**
 * Final Verification Test for Backlink Fix
 * 
 * This script should be pasted into the browser console of the running Electron app
 * to verify that the backlink issue has been resolved.
 */

(async function verifyBacklinkFix() {
  const testLog = [];
  
  function log(message, data = {}) {
    const timestamp = new Date().toISOString();
    const logEntry = { timestamp, message, data };
    testLog.push(logEntry);
    console.log(`[VERIFY ${timestamp}] ${message}`, data);
  }
  
  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  try {
    log('🔬 Starting verification test for backlink fix...');
    
    // Step 1: Open third-note and verify initial state
    log('📖 Opening third-note...');
    const openResult = await window.api.uiOpenNote('third-note');
    
    if (openResult.error) {
      throw new Error(`Failed to open third-note: ${openResult.error}`);
    }
    
    await delay(1000);
    
    // Step 2: Check that backlinks are present initially
    const initialState = await window.api.uiGetState();
    log('Initial state after opening third-note', {
      backlinksContent: initialState.backlinksContent,
      linkStatsForCurrentNote: initialState.linkStatsForCurrentNote
    });
    
    if (initialState.backlinksContent === 'None' || !initialState.linkStatsForCurrentNote || initialState.linkStatsForCurrentNote.inbound === 0) {
      log('❌ VERIFICATION FAILED: No initial backlinks found!');
      return { success: false, error: 'No initial backlinks' };
    }
    
    log('✅ Initial backlinks confirmed:', {
      content: initialState.backlinksContent,
      inbound: initialState.linkStatsForCurrentNote.inbound,
      inboundFrom: initialState.linkStatsForCurrentNote.inboundFrom
    });
    
    // Step 3: Make multiple edits to test stability
    for (let i = 1; i <= 3; i++) {
      log(`✏️ Making edit #${i}...`);
      
      const testText = `\\n\\n<!-- Verification Edit #${i} at ${new Date().toISOString()} -->`;
      const editResult = await window.api.uiTypeInEditor(testText, true);
      
      if (editResult.error) {
        throw new Error(`Failed to edit #${i}: ${editResult.error}`);
      }
      
      // Wait for autosave
      log(`💾 Waiting for autosave #${i}...`);
      const autosaveResult = await window.api.uiWaitForAutosave(10000);
      
      if (autosaveResult.error) {
        log(`⚠️ Autosave #${i} timeout/error:`, autosaveResult);
      } else {
        log(`✅ Autosave #${i} completed`);
      }
      
      // Check backlinks after this edit
      const afterEditState = await window.api.uiGetState();
      log(`📊 State after edit #${i}:`, {
        backlinksContent: afterEditState.backlinksContent,
        inbound: afterEditState.linkStatsForCurrentNote?.inbound,
        inboundFrom: afterEditState.linkStatsForCurrentNote?.inboundFrom
      });
      
      // Verify backlinks are still present
      if (afterEditState.backlinksContent === 'None' || !afterEditState.linkStatsForCurrentNote || afterEditState.linkStatsForCurrentNote.inbound === 0) {
        log(`🚨 BACKLINKS LOST AFTER EDIT #${i}!`);
        return { 
          success: false, 
          error: `Backlinks disappeared after edit #${i}`,
          editNumber: i,
          finalState: afterEditState
        };
      }
      
      log(`✅ Backlinks preserved after edit #${i}`);
      
      // Small delay between edits
      await delay(1000);
    }
    
    // Step 4: Final state verification
    const finalState = await window.api.uiGetState();
    log('🏆 FINAL VERIFICATION:', {
      backlinksContent: finalState.backlinksContent,
      linkStatsForCurrentNote: finalState.linkStatsForCurrentNote,
      editorContentLength: finalState.editorContent?.length
    });
    
    // Collect debug logs for analysis
    const debugLogs = await window.api.uiGetDebugLogs(20);
    log('📋 Recent debug logs collected', { count: debugLogs.logs?.length });
    
    if (debugLogs.logs) {
      const linkStatsLogs = debugLogs.logs.filter(log => 
        log.includes('linkStats') || log.includes('backlink') || log.includes('autosave')
      );
      log('🔍 Relevant debug entries:', linkStatsLogs);
    }
    
    log('🎉 VERIFICATION COMPLETED SUCCESSFULLY!');
    log('✅ Backlinks remained stable through multiple edits and autosaves');
    
    return {
      success: true,
      summary: {
        initialBacklinks: initialState.backlinksContent,
        finalBacklinks: finalState.backlinksContent,
        editsCompleted: 3,
        backlinksStable: true
      },
      testLog
    };
    
  } catch (error) {
    log('💥 Verification failed with error', { 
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
