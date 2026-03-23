/**
 * Demo script showing how to use the multiple collections feature
 * This demonstrates the main user workflows
 */

console.log(`
==============================================
NOTES AT WORK - MULTIPLE COLLECTIONS DEMO
==============================================

This demo shows the new multiple collections feature that has been added to Notes at Work.

🔸 WHAT'S NEW:

1. Open Collection via File Menu
   - File → Open Collection... (Ctrl+O)
   - Browse and select any folder to use as a notes collection

2. Most Recently Used (MRU) Collections
   - File → Recent Collections
   - Quick access to your recently opened collections

3. Collection Types Supported:
   ✅ Empty folders (will be initialized)
   ✅ Folders with .md files in root (will be organized)
   ✅ Folders with notes/ subfolder
   ✅ Folders with data/notes/ structure (preferred)
   ❌ Folders with conflicting files

4. Automatic Organization:
   - Collections use data/notes/, data/indexes/, data/attachments/ structure
   - Existing .md files in root are moved to data/notes/
   - Settings and MRU list saved in user data directory

🔸 HOW TO USE:

1. Start the application normally
2. Use File → Open Collection... to open a different folder
3. The app validates the folder and shows appropriate messages
4. Recent collections appear in File → Recent Collections menu
5. Current collection path is shown at the bottom of the sidebar

🔸 VALIDATION EXAMPLES:

Valid Collections:
- Empty folder: "Empty folder - will be initialized as a new collection"
- With notes: "Valid collection with X notes"
- Root .md files: "Valid collection with X notes in root folder"

Invalid Collections:
- Not a directory: "Selected path is not a directory"
- Conflicting files: "Folder contains files that may conflict with notes collection structure"

🔸 TECHNICAL DETAILS:

- Configuration saved to: [userData]/config.json
- Default collection: Current working directory (backward compatible)
- Collection structure: collection-folder/data/{notes,indexes,attachments}/
- MRU limit: 10 most recent collections

🔸 ERROR HANDLING:

The application provides clear error messages for:
- Invalid folder selection
- Folder access permission issues
- Conflicting file structures
- Missing folders (with option to remove from MRU)

🔸 TESTING:

To test the collection functionality, run:
  node test-collections.js

This tests validation, initialization, MRU functionality, and persistence.

==============================================
`);

console.log('Demo completed. Start the application and try File → Open Collection... to see the new feature in action!');
