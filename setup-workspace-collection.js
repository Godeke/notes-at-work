const fs = require('fs').promises;
const path = require('path');

async function setupWorkspaceCollection() {
  console.log('=== Setting up Workspace Collection for Testing ===');
  
  // Update config to use workspace collection
  const configPath = path.join(require('os').homedir(), 'AppData', 'Roaming', 'notes-at-work-copilot', 'config.json');
  const workspacePath = process.cwd();
  
  console.log('1. Updating config to use workspace collection...');
  const config = {
    currentCollection: workspacePath,
    recentCollections: [workspacePath, "E:\\Dropbox\\Text Notes\\Notes at work copilot"],
    maxRecentCollections: 10
  };
  
  await fs.writeFile(configPath, JSON.stringify(config, null, 2));
  console.log(`✓ Config updated to use: ${workspacePath}`);
  
  console.log('2. Creating test note with image in workspace collection...');
  
  const notesDir = path.join(workspacePath, 'data', 'notes');
  const attachmentsDir = path.join(workspacePath, 'data', 'attachments', 'salesforce');
  
  // Ensure directories exist
  await fs.mkdir(notesDir, { recursive: true });
  await fs.mkdir(attachmentsDir, { recursive: true });
  
  // Create salesforce note with image
  const noteContent = `---
title: Salesforce
updated_at: ${new Date().toISOString()}
---

The note loaded!

![StarCitizen-Misc-Endeavor-Organics - Copy.jpg](data/attachments/salesforce/StarCitizen-Misc-Endeavor-Organics - Copy.jpg)
`;

  const notePath = path.join(notesDir, 'salesforce.md');
  await fs.writeFile(notePath, noteContent);
  console.log('✓ Salesforce note created');
  
  // Ensure test image exists
  const imagePath = path.join(attachmentsDir, 'StarCitizen-Misc-Endeavor-Organics - Copy.jpg');
  try {
    await fs.access(imagePath);
    console.log('✓ Test image already exists');
  } catch {
    console.log('Creating test image...');
    // Try to copy from target if it exists
    const sourcePath = path.join(workspacePath, 'data', 'attachments', 'target', 'Screenshot 2025-08-13 133503.png');
    try {
      await fs.copyFile(sourcePath, imagePath);
      console.log('✓ Test image copied');
    } catch {
      // Create a small dummy file if no source image
      await fs.writeFile(imagePath, 'dummy image data');
      console.log('✓ Dummy image file created');
    }
  }
  
  console.log('3. Debugging the image rendering issue...');
  console.log('Current diagnosis:');
  console.log('- markdown-it should render ![...](path) as <img src="path">');
  console.log('- fixAttachmentImages() should convert relative paths to file:// URLs');
  console.log('- If still showing as text, markdown-it might not be working properly');
  
  console.log('4. Let me check the markdown-it configuration...');
  
  const rendererPath = path.join(workspacePath, 'renderer', 'renderer.js');
  const rendererContent = await fs.readFile(rendererPath, 'utf8');
  
  // Check if markdown-it is configured to allow HTML
  const mdMatch = rendererContent.match(/markdownit.*\({[^}]+}\)/);
  if (mdMatch) {
    console.log('Found markdown-it config:', mdMatch[0]);
    if (mdMatch[0].includes('html:false')) {
      console.log('⚠️  ISSUE FOUND: markdown-it has html:false, which prevents <img> tags!');
      console.log('   This explains why images show as text instead of rendering.');
    }
  }
  
  console.log('\n5. Solution:');
  console.log('The issue is likely that markdown-it is configured with html:false');
  console.log('This prevents it from rendering <img> tags, so images stay as text.');
  console.log('We need to either:');
  console.log('  a) Change html:false to html:true, OR');
  console.log('  b) Use a different approach to render images');
  
  console.log('\n✓ Setup complete. Restart the app to test.');
}

setupWorkspaceCollection().catch(console.error);
