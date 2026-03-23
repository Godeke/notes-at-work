// Test to simulate the exact frontend behavior
async function testFrontendBacklinkIssue() {
  // Simulate the frontend state
  let linkStats = {};
  let currentPath = null;
  let slugToPath = {};
  
  // Mock DOM elements
  const mockBacklinksBody = {
    innerHTML: '',
    textContent: '',
    appendChild: function(element) {
      console.log('appendChild called with:', element.textContent);
    }
  };
  
  // Simulate refreshBacklinksPanel function
  function refreshBacklinksPanel(){
    if(!mockBacklinksBody || !currentPath) return;
    const currentSlug = currentPath.split('/').pop().replace(/\.md$/,'');
    const inbound = (linkStats[currentSlug] && linkStats[currentSlug].inboundFrom) || [];
    console.log(`refreshBacklinksPanel: slug=${currentSlug}, inbound=[${inbound.join(',')}], linkStatsKeys=[${Object.keys(linkStats).join(',')}]`);
    mockBacklinksBody.innerHTML='';
    if(!inbound.length){ 
      mockBacklinksBody.textContent='None'; 
      console.log('Setting backlinks to None');
      return; 
    }
    inbound.forEach(slug => {
      const path = slugToPath[slug];
      if(!path) return;
      const mockElement = { textContent: slug };
      mockBacklinksBody.appendChild(mockElement);
    });
  }
  
  // Simulate the sequence of events
  console.log('=== INITIAL SETUP ===');
  
  // Simulate loadNotes() - this should populate linkStats correctly
  linkStats = {
    'new-note': { inbound: 2, inboundFrom: ['second-note', 'third-note'] },
    'second-note': { inbound: 1, inboundFrom: ['new-note'] },
    'third-note': { inbound: 1, inboundFrom: ['second-note'] }
  };
  slugToPath = {
    'new-note': 'data/notes/new-note.md',
    'second-note': 'data/notes/second-note.md', 
    'third-note': 'data/notes/third-note.md'
  };
  console.log('Initial linkStats:', JSON.stringify(linkStats, null, 2));
  
  console.log('\\n=== OPENING new-note ===');
  // Simulate opening new-note
  currentPath = 'data/notes/new-note.md';
  refreshBacklinksPanel(); // This should show backlinks
  
  console.log('\\n=== TYPING IN EDITOR (adding space) ===');
  // Simulate user typing - this should NOT call refreshBacklinksPanel
  console.log('User types a space - no refreshBacklinksPanel called');
  
  console.log('\\n=== AUTOSAVE TRIGGERED ===');
  // Simulate autosave completing - this should call refreshBacklinksPanel with updated linkStats
  
  // But what if linkStats gets corrupted or reset somehow?
  // Let's test different scenarios:
  
  console.log('\\n--- Scenario 1: linkStats remains correct ---');
  refreshBacklinksPanel(); // Should still show backlinks
  
  console.log('\\n--- Scenario 2: linkStats gets cleared ---');
  linkStats = {}; // This could happen if save fails or returns empty linkStats
  refreshBacklinksPanel(); // Should show None
  
  console.log('\\n--- Scenario 3: linkStats missing current note ---');
  linkStats = {
    'second-note': { inbound: 1, inboundFrom: ['new-note'] },
    'third-note': { inbound: 1, inboundFrom: ['second-note'] }
    // new-note missing!
  };
  refreshBacklinksPanel(); // Should show None
  
  console.log('\\n--- Scenario 4: linkStats has current note but no inboundFrom ---');
  linkStats = {
    'new-note': { inbound: 2 }, // missing inboundFrom!
    'second-note': { inbound: 1, inboundFrom: ['new-note'] },
    'third-note': { inbound: 1, inboundFrom: ['second-note'] }
  };
  refreshBacklinksPanel(); // Should show None
}

testFrontendBacklinkIssue();
