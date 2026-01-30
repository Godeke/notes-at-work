# Design Document: Delete Note Feature

## Overview

This design document describes the implementation of a delete note feature for the note-taking application. The feature will add a delete button to the UI that allows users to remove notes while ensuring all related data structures (indexes, forward links, backlinks, and attachments) are properly cleaned up to maintain system integrity.

The implementation follows the existing architecture pattern where the NotesService orchestrates operations between the FileManager and IndexManager, ensuring consistency between file operations and index updates.

## Architecture

The delete note feature integrates into the existing three-layer architecture:

1. **UI Layer (renderer/renderer.js)**: Provides the delete button and confirmation dialog, handles user interaction
2. **Service Layer (src/notesService.js)**: Orchestrates the deletion workflow, coordinates between managers
3. **Manager Layer**: 
   - **IndexManager (src/indexManager.js)**: Handles index and link graph cleanup
   - **FileManager (src/fileManager.js)**: Handles file and attachment deletion

The deletion flow follows this sequence:
```
User clicks delete → Confirmation dialog → NotesService.deleteNote() → 
IndexManager.removeFromIndex() → FileManager.deleteNote() → 
FileManager.deleteAttachments() → IndexManager.saveIndexes() → 
UI refresh
```

## Components and Interfaces

### 1. UI Component (renderer/renderer.js)

**New Elements:**
- Delete button in the toolbar (next to rename button)
- Confirmation modal dialog for delete confirmation

**New Functions:**

```javascript
// Show delete confirmation modal
function showDeleteModal(noteTitle, notePath) {
  // Display modal with note title
  // Handle confirm/cancel actions
  // Call performDelete on confirm
}

// Perform the actual deletion
async function performDelete(notePath) {
  // Call window.api.deleteNote(notePath)
  // Handle response and errors
  // Update UI state on success
}

// Update UI after deletion
function handleDeleteSuccess(linkStats) {
  // Clear editor and current note state
  // Refresh note list
  // Update link statistics
  // Show success message
}
```

**Event Handlers:**
- Delete button click → showDeleteModal()
- Modal confirm → performDelete()
- Modal cancel → hide modal

### 2. NotesService (src/notesService.js)

**Existing Method Enhancement:**

The `deleteNote(relPath)` method already exists but needs to be enhanced to handle:
- Attachment cleanup
- More comprehensive error handling
- Validation of cleanup success

**Enhanced Method Signature:**

```javascript
async deleteNote(relPath) {
  // Input: relative path to note
  // Output: { ok: boolean, linkStats: object, error?: string }
  
  // 1. Resolve full path
  // 2. Extract slug
  // 3. Remove from indexes (IndexManager.removeFromIndex)
  // 4. Delete attachments (FileManager.deleteAttachments)
  // 5. Delete note file (FileManager.deleteNote)
  // 6. Save updated indexes
  // 7. Validate link graph
  // 8. Return updated link statistics
}
```

### 3. IndexManager (src/indexManager.js)

**Existing Method:**

The `removeFromIndex(notePath)` method already exists and handles:
- Removing slug from titleIndex
- Removing content tokens from contentIndex
- Calling `removePageFromFastBacklinks(slug)` for link cleanup

The `removePageFromFastBacklinks(slug)` method already exists and handles:
- Removing forward links from the deleted note
- Updating backlinks in target notes
- Removing backlinks to the deleted note
- Updating forward links in source notes

**No changes needed** - existing implementation is complete.

### 4. FileManager (src/fileManager.js)

**Existing Method:**

The `deleteNote(fullPath)` method already exists.

**New Method Needed:**

```javascript
async deleteAttachments(noteSlug) {
  // Input: note slug
  // Output: { ok: boolean, error?: string }
  
  // 1. Construct attachment directory path
  // 2. Check if directory exists
  // 3. Delete directory and all contents recursively
  // 4. Return success/failure
}
```

### 5. IPC Bridge (main.js / preload.js)

**New IPC Handler:**

```javascript
// In main.js
ipcMain.handle('delete-note', async (event, relPath) => {
  return await notesService.deleteNote(relPath);
});
```

**New Preload Exposure:**

```javascript
// In preload.js
deleteNote: (relPath) => ipcRenderer.invoke('delete-note', relPath)
```

## Data Models

### Delete Operation Request

```javascript
{
  relPath: string  // Relative path to note (e.g., "data/notes/my-note.md")
}
```

### Delete Operation Response

```javascript
{
  ok: boolean,           // Success flag
  linkStats: {           // Updated link statistics for all notes
    [slug]: {
      outbound: number,
      outboundTo: string[],
      inbound: number,
      inboundFrom: string[]
    }
  },
  error?: string         // Error message if ok is false
}
```

### UI State Changes

```javascript
{
  currentPath: null,     // Clear current note
  dirty: false,          // Clear dirty flag
  editorContent: '',     // Clear editor
  noteTitle: '',         // Clear title
  backlinks: []          // Clear backlinks panel
}
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Complete Index Removal

*For any* note that is deleted, the note's slug should not appear in titleIndex, contentIndex, forwardLinks, or backLinks after deletion completes.

**Validates: Requirements 3.1, 3.4, 4.4, 5.3**

### Property 2: Bidirectional Link Consistency

*For any* note deletion, after the operation completes, the link graph should maintain bidirectional consistency where if note A links to note B, then note B's backlinks include note A.

**Validates: Requirements 6.1, 6.4**

### Property 3: Forward Link Cleanup

*For any* deleted note that had forward links, all target notes should have the deleted note removed from their backlinks arrays after deletion completes.

**Validates: Requirements 4.1, 4.2, 4.3**

### Property 4: Backlink Cleanup

*For any* deleted note that had backlinks, all source notes should have the deleted note removed from their forward links arrays after deletion completes.

**Validates: Requirements 5.1, 5.2, 5.3**

### Property 5: File System Cleanup

*For any* note that is deleted, the note file should not exist in the file system after deletion completes.

**Validates: Requirements 2.1, 2.2**

### Property 6: Attachment Cleanup

*For any* note with attachments that is deleted, the note's attachment directory should not exist in the file system after deletion completes.

**Validates: Requirements 9.1, 9.2, 9.4**

### Property 7: UI State Consistency

*For any* note deletion, after the operation completes, the UI should have no current note open and the deleted note should not appear in the note list.

**Validates: Requirements 7.1, 7.2**

### Property 8: Link Statistics Update

*For any* note deletion that affects other notes' link counts, all affected notes should have updated link statistics reflecting the removal of links to/from the deleted note.

**Validates: Requirements 5.4, 7.3**

## Error Handling

### Error Scenarios

1. **File Not Found**: Note file doesn't exist
   - Return error: "Note file not found"
   - Do not modify indexes

2. **File Deletion Failed**: File system error during deletion
   - Log error with details
   - Indexes already updated (inconsistent state)
   - Return error: "Failed to delete note file: {reason}"

3. **Index Update Failed**: Error during index operations
   - Abort deletion
   - Preserve note file
   - Return error: "Failed to update indexes: {reason}"

4. **Attachment Deletion Failed**: Error deleting attachments
   - Log warning
   - Continue with note deletion
   - Return success with warning

5. **Validation Failed**: Link graph validation fails after deletion
   - Log validation errors
   - Attempt automatic repair via rebuildIndexes()
   - Return error if repair fails

### Error Recovery

**Inconsistent State Recovery:**
If file deletion fails after indexes are updated:
1. Log error with full diagnostic information
2. Note will be missing from indexes but file still exists
3. User can manually delete file or rebuild indexes
4. Next index rebuild will detect and remove orphaned file

**Validation Failure Recovery:**
If link graph validation fails:
1. Log all validation errors
2. Attempt automatic repair via `IndexManager.rebuildIndexes()`
3. Re-validate after repair
4. Return success if repair succeeds, error if repair fails

## Testing Strategy

### Unit Tests

Unit tests will verify specific examples and edge cases:

1. **Delete note with no links**: Verify clean deletion
2. **Delete note with forward links only**: Verify target backlinks updated
3. **Delete note with backlinks only**: Verify source forward links updated
4. **Delete note with both forward and backlinks**: Verify bidirectional cleanup
5. **Delete note with attachments**: Verify attachment directory removed
6. **Delete non-existent note**: Verify error handling
7. **Delete note with file system error**: Verify error handling and state preservation

### Property-Based Tests

Property-based tests will verify universal properties across randomized inputs. Each test should run a minimum of 100 iterations.

**Test Configuration:**
- Library: fast-check (for JavaScript/TypeScript)
- Iterations: 100 minimum per property
- Tag format: `Feature: delete-note-feature, Property {number}: {property_text}`

**Property Test Cases:**

1. **Property 1 Test**: Generate random notes with random content, delete each note, verify slug doesn't appear in any index
   - Tag: `Feature: delete-note-feature, Property 1: Complete Index Removal`

2. **Property 2 Test**: Generate random note graphs, delete random notes, verify link graph bidirectional consistency
   - Tag: `Feature: delete-note-feature, Property 2: Bidirectional Link Consistency`

3. **Property 3 Test**: Generate random notes with forward links, delete source notes, verify target backlinks updated
   - Tag: `Feature: delete-note-feature, Property 3: Forward Link Cleanup`

4. **Property 4 Test**: Generate random notes with backlinks, delete target notes, verify source forward links updated
   - Tag: `Feature: delete-note-feature, Property 4: Backlink Cleanup`

5. **Property 5 Test**: Generate random notes, delete them, verify files don't exist
   - Tag: `Feature: delete-note-feature, Property 5: File System Cleanup`

6. **Property 6 Test**: Generate random notes with attachments, delete notes, verify attachment directories don't exist
   - Tag: `Feature: delete-note-feature, Property 6: Attachment Cleanup`

7. **Property 7 Test**: Generate random UI states with open notes, delete current note, verify UI state cleared
   - Tag: `Feature: delete-note-feature, Property 7: UI State Consistency`

8. **Property 8 Test**: Generate random note graphs, delete notes, verify link statistics updated for all affected notes
   - Tag: `Feature: delete-note-feature, Property 8: Link Statistics Update`

### Integration Tests

Integration tests will verify the complete deletion workflow:

1. **End-to-end deletion**: Create note → add links → delete → verify all cleanup
2. **UI integration**: Simulate user clicking delete → confirm → verify UI updates
3. **Multi-note deletion**: Delete multiple notes in sequence → verify consistency
4. **Concurrent operations**: Attempt deletion during other operations → verify safety

### Manual Testing

Manual testing checklist:

1. Delete a note with no links → verify clean removal
2. Delete a note that other notes link to → verify backlinks updated
3. Delete a note with attachments → verify attachments removed
4. Cancel deletion confirmation → verify note preserved
5. Delete currently open note → verify editor cleared
6. Delete note and verify note list updates immediately
7. Delete note and verify link badges update on other notes
