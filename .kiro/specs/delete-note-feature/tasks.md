# Implementation Plan: Delete Note Feature

## Overview

This implementation plan breaks down the delete note feature into discrete coding tasks. The implementation follows the existing architecture pattern and adds a delete button to the UI, implements the deletion workflow in the service layer, and ensures proper cleanup of all data structures.

## Tasks

- [x] 1. Add FileManager.deleteAttachments() method
  - Implement method to delete a note's attachment directory
  - Handle case where attachment directory doesn't exist
  - Return success/failure status
  - _Requirements: 9.1, 9.2, 9.4_

- [x] 2. Enhance NotesService.deleteNote() method
  - Add attachment cleanup before file deletion
  - Add comprehensive error handling for each step
  - Add validation of cleanup success
  - Return updated link statistics on success
  - _Requirements: 2.1, 2.2, 3.3, 9.2, 10.1, 10.2, 10.3, 10.4_

- [ ]* 2.1 Write property test for NotesService.deleteNote()
  - **Property 1: Complete Index Removal**
  - **Validates: Requirements 3.1, 3.4, 4.4, 5.3**

- [ ]* 2.2 Write property test for file system cleanup
  - **Property 5: File System Cleanup**
  - **Validates: Requirements 2.1, 2.2**

- [ ]* 2.3 Write property test for attachment cleanup
  - **Property 6: Attachment Cleanup**
  - **Validates: Requirements 9.1, 9.2, 9.4**

- [ ]* 2.4 Write unit tests for error handling
  - Test file deletion failure
  - Test index update failure
  - Test attachment deletion failure
  - _Requirements: 8.1, 8.2, 8.3, 10.2, 10.4_

- [x] 3. Add IPC handlers for delete operation
  - Add 'delete-note' IPC handler in main.js
  - Expose deleteNote method in preload.js
  - Test IPC communication
  - _Requirements: 2.1_

- [ ] 4. Implement delete button UI
  - [x] 4.1 Add delete button to toolbar
    - Add button element next to rename button
    - Style button consistently with existing buttons
    - Disable button when no note is open
    - _Requirements: 1.1, 1.2_

  - [x] 4.2 Create delete confirmation modal
    - Add modal HTML structure to index.html
    - Style modal for confirmation dialog
    - Show note title in confirmation message
    - Add confirm and cancel buttons
    - _Requirements: 1.3_

  - [x] 4.3 Implement showDeleteModal() function
    - Display modal with note title
    - Set up event handlers for confirm/cancel
    - Handle escape key to cancel
    - Handle click outside modal to cancel
    - _Requirements: 1.3, 1.5_

  - [x] 4.4 Implement performDelete() function
    - Call window.api.deleteNote(currentPath)
    - Handle success response
    - Handle error response
    - Show error message to user on failure
    - _Requirements: 1.4, 8.1, 8.4_

  - [x] 4.5 Implement handleDeleteSuccess() function
    - Clear editor and current note state
    - Update global state variables (currentPath, dirty)
    - Refresh note list
    - Update link statistics
    - Update backlinks panel
    - Show success message
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

- [ ]* 4.6 Write unit tests for UI components
  - Test delete button visibility states
  - Test modal show/hide behavior
  - Test confirmation flow
  - Test cancellation flow
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

- [x] 5. Checkpoint - Ensure all tests pass
  - Run all unit tests and property tests
  - Verify no regressions in existing functionality
  - Ask the user if questions arise

- [ ] 6. Write property tests for link graph consistency
  - [ ]* 6.1 Write property test for bidirectional consistency
    - **Property 2: Bidirectional Link Consistency**
    - **Validates: Requirements 6.1, 6.4**

  - [ ]* 6.2 Write property test for forward link cleanup
    - **Property 3: Forward Link Cleanup**
    - **Validates: Requirements 4.1, 4.2, 4.3**

  - [ ]* 6.3 Write property test for backlink cleanup
    - **Property 4: Backlink Cleanup**
    - **Validates: Requirements 5.1, 5.2, 5.3**

  - [ ]* 6.4 Write property test for link statistics update
    - **Property 8: Link Statistics Update**
    - **Validates: Requirements 5.4, 7.3**

- [ ] 7. Write property test for UI state consistency
  - [ ]* 7.1 Write property test for UI state after deletion
    - **Property 7: UI State Consistency**
    - **Validates: Requirements 7.1, 7.2**

- [ ] 8. Integration testing
  - [ ]* 8.1 Write integration test for complete deletion workflow
    - Create note → add links → delete → verify all cleanup
    - _Requirements: All requirements_

  - [ ]* 8.2 Write integration test for UI workflow
    - Open note → click delete → confirm → verify UI updates
    - _Requirements: 1.1, 1.3, 1.4, 7.1, 7.2, 7.3, 7.4, 7.5_

  - [ ]* 8.3 Write integration test for deletion with backlinks
    - Create note graph → delete note with backlinks → verify affected notes updated
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 7.3_

- [ ] 9. Final checkpoint - Ensure all tests pass
  - Run complete test suite
  - Verify all property tests pass (100+ iterations each)
  - Verify all integration tests pass
  - Ask the user if questions arise

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Property tests validate universal correctness properties
- Unit tests validate specific examples and edge cases
- Integration tests verify the complete workflow
- The existing IndexManager.removeFromIndex() and removePageFromFastBacklinks() methods already handle link graph cleanup correctly, so no changes are needed there
