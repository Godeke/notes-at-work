const NotesService = require('./src/notesService');
const path = require('path');

async function rebuildIndexesForMigration() {
  console.log('=== Rebuilding Indexes for Fast Backlinks Migration ===');
  
  try {
    const service = new NotesService({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    });
    
    console.log('1. Rebuilding all indexes to populate fast backlinks...');
    await service.rebuildIndexes((processed, total) => {
      console.log(`   Processing: ${processed}/${total} files`);
    });
    
    console.log('2. Verifying fast backlinks were created...');
    const stats = service.getLinkStats();
    const pages = Object.keys(stats);
    console.log(`   Created backlinks for ${pages.length} pages`);
    
    if (pages.length > 0) {
      console.log('3. Sample backlinks data:');
      pages.slice(0, 3).forEach(page => {
        const pageStats = stats[page];
        console.log(`   ${page}:`);
        console.log(`     Inbound: ${pageStats.inbound} from [${pageStats.inboundFrom.join(', ')}]`);
        console.log(`     Outbound: ${pageStats.outbound} to [${pageStats.outboundTo.join(', ')}]`);
      });
    }
    
    console.log('4. Checking index files...');
    const fs = require('fs').promises;
    const indexesDir = path.join(process.cwd(), 'data', 'indexes');
    
    try {
      const forwardLinks = await fs.readFile(path.join(indexesDir, 'forward_links.json'), 'utf8');
      const fl = JSON.parse(forwardLinks);
      console.log(`   forward_links.json: ${Object.keys(fl).length} pages`);
    } catch (e) {
      console.log('   forward_links.json: NOT FOUND');
    }
    
    try {
      const backLinks = await fs.readFile(path.join(indexesDir, 'back_links.json'), 'utf8');
      const bl = JSON.parse(backLinks);
      console.log(`   back_links.json: ${Object.keys(bl).length} pages`);
    } catch (e) {
      console.log('   back_links.json: NOT FOUND');
    }
    
    console.log('✅ Indexes rebuilt successfully! Fast backlinks are now populated.');
    
  } catch (error) {
    console.error('❌ Rebuild failed:', error.message);
    console.error(error.stack);
  }
}

rebuildIndexesForMigration();
