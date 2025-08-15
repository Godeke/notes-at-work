const path = require('path');
const fs = require('fs');
const NotesService = require('./src/notesService');

async function traceAllNoteProcessing() {
  console.log('🔍 Tracing link processing for all notes...\n');
  
  const service = new NotesService();
  await service.initialize('./data');
  
  console.log('📊 Initial state after loading:');
  const linkGraph = service.indexManager.linkGraph;
  console.log('Outbound links:');
  Object.keys(linkGraph.outbound).forEach(slug => {
    console.log(`  ${slug} -> [${linkGraph.outbound[slug].join(', ')}]`);
  });
  console.log('Inbound links:');
  Object.keys(linkGraph.inbound).forEach(slug => {
    console.log(`  ${slug} <- [${linkGraph.inbound[slug].join(', ')}]`);
  });
  
  console.log('\n📝 Now forcing re-processing of second-note...');
  const secondNotePath = path.join('./data/notes', 'second-note.md');
  const secondNoteContent = fs.readFileSync(secondNotePath, 'utf8');
  console.log('second-note content:', JSON.stringify(secondNoteContent.substring(0, 200)));
  
  // This should trigger our diagnostic logging for second-note
  await service.updateNote('second-note.md', secondNoteContent);
  
  console.log('\n📊 After re-processing second-note:');
  const afterLinkGraph = service.indexManager.linkGraph;
  console.log('Outbound links:');
  Object.keys(afterLinkGraph.outbound).forEach(slug => {
    console.log(`  ${slug} -> [${afterLinkGraph.outbound[slug].join(', ')}]`);
  });
  console.log('Inbound links:');
  Object.keys(afterLinkGraph.inbound).forEach(slug => {
    console.log(`  ${slug} <- [${afterLinkGraph.inbound[slug].join(', ')}]`);
  });
  
  console.log('\n📊 Final LinkStats:');
  const finalStats = service.indexManager.getLinkStats();
  Object.keys(finalStats).forEach(slug => {
    console.log(`${slug}:`, JSON.stringify(finalStats[slug], null, 2));
  });
}

traceAllNoteProcessing().catch(console.error);
