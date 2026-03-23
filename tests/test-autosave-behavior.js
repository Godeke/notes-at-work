const NotesService = require('../src/notesService');
const path = require('path');

async function testAutosaveBehavior() {
  console.log('=== Testing Auto-save Backlinks Behavior ===');
  
  try {
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    await service.initialize();
    
    console.log('1. Initial state - checking backlinks for all notes...');
    let stats = service.getLinkStats();
    Object.keys(stats).forEach(page => {
      const s = stats[page];
      console.log(`   ${page}: ${s.inbound} inbound [${s.inboundFrom.join(', ')}]`);
    });
    
    console.log('\\n2. Simulating user editing a note (like autosave scenario)...');
    
    // Choose a note that has backlinks
    const targetNote = 'target';
    const targetPath = 'data/notes/target.md';
    
    console.log(`   Editing note: ${targetNote}`);
    const beforeStats = stats[targetNote];
    console.log(`   Before edit - ${targetNote} has ${beforeStats.inbound} backlinks: [${beforeStats.inboundFrom.join(', ')}]`);
    
    // Read current content
    const currentContent = await service.readNote(targetPath);
    console.log(`   Current content length: ${currentContent.content.length} chars`);
    
    // Simulate adding content (like user typing)
    const newContent = currentContent.content + '\\n\\nAdded some new content at ' + new Date().toISOString();
    console.log(`   New content length: ${newContent.length} chars`);
    
    console.log('\\n3. Triggering save (simulating autosave)...');
    const saveResult = await service.updateNote(targetPath, newContent);
    
    console.log(`   Save successful: ${saveResult.ok}`);
    console.log(`   Save returned linkStats keys: [${Object.keys(saveResult.linkStats).join(', ')}]`);
    
    const afterStats = saveResult.linkStats[targetNote];
    console.log(`   After save - ${targetNote} has ${afterStats?.inbound || 0} backlinks: [${(afterStats?.inboundFrom || []).join(', ')}]`);
    
    console.log('\\n4. Comparing before and after...');
    const backlinksLost = (beforeStats.inbound > 0) && (afterStats?.inbound === 0);
    const backlinksMaintained = beforeStats.inbound === (afterStats?.inbound || 0);
    
    if (backlinksLost) {
      console.log('❌ ISSUE DETECTED: Backlinks were lost during save!');
      console.log(`   Before: ${beforeStats.inbound} backlinks [${beforeStats.inboundFrom.join(', ')}]`);
      console.log(`   After: ${afterStats?.inbound || 0} backlinks [${(afterStats?.inboundFrom || []).join(', ')}]`);
    } else if (backlinksMaintained) {
      console.log('✅ SUCCESS: Backlinks maintained during save');
      console.log(`   Consistent: ${beforeStats.inbound} backlinks maintained`);
    } else {
      console.log('ℹ️  INFO: Backlink count changed (may be expected)');
      console.log(`   Before: ${beforeStats.inbound} vs After: ${afterStats?.inbound || 0}`);
    }
    
    console.log('\\n5. Checking other notes affected by the change...');
    const newFullStats = service.getLinkStats();
    
    // Check if any note that was linking to target lost its outbound links
    beforeStats.inboundFrom.forEach(linkingPage => {
      const beforeLinkingStats = stats[linkingPage];
      const afterLinkingStats = newFullStats[linkingPage];
      
      const stillLinksToTarget = afterLinkingStats?.outboundTo?.includes(targetNote) || false;
      console.log(`   ${linkingPage} still links to ${targetNote}: ${stillLinksToTarget ? '✅' : '❌'}`);
      
      if (!stillLinksToTarget && beforeLinkingStats?.outboundTo?.includes(targetNote)) {
        console.log(`     WARNING: ${linkingPage} lost its link to ${targetNote}`);
      }
    });
    
    console.log('\\n6. Full system validation...');
    const allPagesAfter = Object.keys(newFullStats);
    let allValid = true;
    
    allPagesAfter.forEach(page => {
      const pageStats = newFullStats[page];
      
      // Check if inbound count matches inboundFrom array length
      if (pageStats.inbound !== pageStats.inboundFrom.length) {
        console.log(`❌ ${page}: inbound count (${pageStats.inbound}) doesn't match inboundFrom array length (${pageStats.inboundFrom.length})`);
        allValid = false;
      }
      
      // Check if outbound count matches outboundTo array length  
      if (pageStats.outbound !== pageStats.outboundTo.length) {
        console.log(`❌ ${page}: outbound count (${pageStats.outbound}) doesn't match outboundTo array length (${pageStats.outboundTo.length})`);
        allValid = false;
      }
    });
    
    if (allValid) {
      console.log('✅ All backlinks data is consistent');
    } else {
      console.log('❌ Some backlinks data is inconsistent');
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  }
}

testAutosaveBehavior();
