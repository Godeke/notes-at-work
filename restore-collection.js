// Tool to switch back to your original collection

const fs = require('fs').promises;

async function restoreOriginalCollection() {
  console.log('=== Restoring Original Collection ===');
  
  const config = {
    currentCollection: "E:\\Dropbox\\Text Notes\\Notes at work copilot",
    recentCollections: [
      "E:\\Dropbox\\Text Notes\\Notes at work copilot",
      "G:\\git-time\\NotesAtWorkCopilot"
    ],
    maxRecentCollections: 10
  };
  
  const configPath = "C:\\Users\\godek\\AppData\\Roaming\\notes-at-work-copilot\\config.json";
  
  await fs.writeFile(configPath, JSON.stringify(config, null, 2));
  
  console.log('✅ Restored original collection: E:\\Dropbox\\Text Notes\\Notes at work copilot');
  console.log('   Restart the app to switch back to your original notes.');
}

// Run if called directly
if (require.main === module) {
  restoreOriginalCollection().catch(console.error);
}

module.exports = restoreOriginalCollection;
