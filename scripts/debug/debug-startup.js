const path = require('path');
const fs = require('fs');
const NotesService = require('./src/notesService');

async function debugStartupIssue() {
  console.log('🔍 Debugging startup index loading...\n');
  
  console.log('📁 Current link_graph.json contents:');
  const linkGraphFile = './data/indexes/link_graph.json';
  const linkGraphContent = JSON.parse(fs.readFileSync(linkGraphFile, 'utf8'));
  console.log('second-note outbound:', linkGraphContent.outbound['second-note']);
  console.log('third-note inbound:', linkGraphContent.inbound['third-note']);
  
  console.log('\n🚀 Creating fresh NotesService...');
  const service = new NotesService();
  
  console.log('🔄 Initializing service...');
  await service.initialize('./data');
  
  console.log('\n📊 After initialization:');
  const linkGraph = service.indexManager.linkGraph;
  console.log('second-note outbound:', linkGraph.outbound['second-note']);
  console.log('third-note inbound:', linkGraph.inbound['third-note']);
  
  console.log('\n📊 LinkStats after initialization:');
  const stats = service.indexManager.getLinkStats();
  console.log('third-note stats:', JSON.stringify(stats['third-note'], null, 2));
  
  console.log('\n📝 Reading second-note content to verify:');
  const secondNoteContent = fs.readFileSync('./data/notes/second-note.md', 'utf8');
  const hasThirdNoteLink = secondNoteContent.includes('[[third-note]]');
  console.log('second-note contains [[third-note]]:', hasThirdNoteLink);
  if (hasThirdNoteLink) {
    const linkMatch = secondNoteContent.match(/\[\[third-note\]\]/g);
    console.log('Found link(s):', linkMatch);
  }
}

debugStartupIssue().catch(console.error);
