/**
 * Validation script to ensure the multiple collections feature works correctly
 * and doesn't break existing functionality
 */

const path = require('path');
const fs = require('fs').promises;

async function validateSetup() {
  console.log('🔍 Validating Notes at Work Collection Setup\n');
  
  const currentDir = process.cwd();
  const notesDir = path.join(currentDir, 'data', 'notes');
  const indexesDir = path.join(currentDir, 'data', 'indexes');
  const attachmentsDir = path.join(currentDir, 'data', 'attachments');
  
  try {
    // Check if original structure exists
    console.log('1. Checking original project structure...');
    
    const notesExists = await fs.access(notesDir).then(() => true).catch(() => false);
    const indexesExists = await fs.access(indexesDir).then(() => true).catch(() => false);
    const attachmentsExists = await fs.access(attachmentsDir).then(() => true).catch(() => false);
    
    console.log(`   ✅ data/notes/: ${notesExists ? 'EXISTS' : 'MISSING'}`);
    console.log(`   ✅ data/indexes/: ${indexesExists ? 'EXISTS' : 'MISSING'}`);
    console.log(`   ✅ data/attachments/: ${attachmentsExists ? 'EXISTS' : 'MISSING'}`);
    
    if (!notesExists) {
      console.log('   ❌ Original notes directory is missing!');
      return false;
    }
    
    // Check notes in the directory
    console.log('\n2. Checking notes in directory...');
    const noteFiles = await fs.readdir(notesDir);
    const mdFiles = noteFiles.filter(file => file.endsWith('.md'));
    
    console.log(`   📄 Found ${mdFiles.length} markdown files:`);
    mdFiles.forEach(file => {
      console.log(`       - ${file}`);
    });
    
    if (mdFiles.length === 0) {
      console.log('   ⚠️  No notes found in data/notes directory');
    }
    
    // Check if there's a nested data structure (which would be wrong)
    console.log('\n3. Checking for incorrect nested structure...');
    const nestedDataPath = path.join(currentDir, 'data', 'data');
    const hasNestedData = await fs.access(nestedDataPath).then(() => true).catch(() => false);
    
    if (hasNestedData) {
      console.log('   ❌ WARNING: Found nested data/data/ structure - this indicates a configuration issue');
      
      // Check what's in the nested structure
      const nestedItems = await fs.readdir(nestedDataPath);
      console.log('   Nested structure contains:', nestedItems);
    } else {
      console.log('   ✅ No nested data/data structure found - correct setup');
    }
    
    // Check configuration file
    console.log('\n4. Checking configuration...');
    const configPath = path.join(require('os').homedir(), '.notes-at-work', 'config.json');
    const electronConfigPath = path.join(require('os').homedir(), 'AppData', 'Roaming', 'notes-at-work-copilot', 'config.json');
    
    let configExists = false;
    let configContent = null;
    
    // Try Electron config path first
    try {
      configContent = JSON.parse(await fs.readFile(electronConfigPath, 'utf8'));
      configExists = true;
      console.log('   📋 Found Electron config:', electronConfigPath);
    } catch (e) {
      try {
        configContent = JSON.parse(await fs.readFile(configPath, 'utf8'));
        configExists = true;
        console.log('   📋 Found fallback config:', configPath);
      } catch (e2) {
        console.log('   ℹ️  No config file found (using defaults)');
      }
    }
    
    if (configExists && configContent) {
      console.log('   Current collection:', configContent.currentCollection);
      console.log('   Recent collections:', configContent.recentCollections);
      
      // Validate current collection path
      if (configContent.currentCollection) {
        const isCorrectPath = configContent.currentCollection === currentDir;
        const isWrongNestedPath = configContent.currentCollection === path.join(currentDir, 'data');
        
        if (isWrongNestedPath) {
          console.log('   ❌ WARNING: Config points to data/ subfolder instead of project root');
          console.log('   💡 Solution: Delete config file to reset, or use File → Open Collection to set correct path');
        } else if (isCorrectPath) {
          console.log('   ✅ Config points to correct project root');
        } else {
          console.log('   ℹ️  Config points to different collection');
        }
      }
    }
    
    console.log('\n5. Summary:');
    if (notesExists && mdFiles.length > 0 && !hasNestedData) {
      console.log('   ✅ Setup is correct - notes should display properly');
      console.log('   📝 Application should load with notes visible in the sidebar');
      return true;
    } else {
      console.log('   ❌ Setup has issues that may prevent notes from displaying');
      if (hasNestedData) {
        console.log('   🔧 Fix: Remove nested data/data/ structure');
      }
      if (!notesExists || mdFiles.length === 0) {
        console.log('   🔧 Fix: Ensure notes exist in data/notes/ directory');
      }
      return false;
    }
    
  } catch (error) {
    console.error('❌ Validation failed:', error.message);
    return false;
  }
}

// Run validation if this file is executed directly
if (require.main === module) {
  validateSetup().then(success => {
    if (success) {
      console.log('\n🎉 All checks passed! The application should work correctly.');
    } else {
      console.log('\n⚠️  Issues found. Please fix them before running the application.');
    }
  }).catch(console.error);
}

module.exports = { validateSetup };
