# Implementation Plan: Backlinks Stability Fix

## Overview

This implementation plan fixes the critical backlinks stability issue where inbound backlinks are lost during note edits. The approach is to fix the core bug first, add comprehensive testing, then simplify the frontend code that was working around the bug.

## Tasks

- [ ] 1. Fix core backlinks preservation bug in IndexManager
  - [ ] 1.1 Add preserveInboundBacklinks and restoreInboundBacklinks methods to IndexManager
    - Implement preserveInboundBacklinks(slug) to capture current inbound backlinks
    - Implement restoreInboundBacklinks(slug, preserved) to restore captured backlinks
    - Add unit tests for these helper methods
    - _Requirements: 1.1, 1.2, 1.3_
  
  - [ ] 1.2 Modify updateNoteTokensAndLinks to preserve inbound backlinks
    - Call preserveInboundBacklinks before updating links
    - Call restoreInboundBacklinks after updateLinksForNote
    - Add logging to track backlinks state before/after
    - _Requirements: 1.1, 1.2, 1.3_
  
  - [ ]* 1.3 Write unit test for the specific bug scenario
    - Create test: note-a is linked to by note-b
    - Edit note-a and save
    - Verify note-a still has backlink from note-b
    - _Requirements: 1.1_
  
  - [ ]* 1.4 Write property test for inbound backlinks preservation
    - **Property 1: Inbound Backlinks Preservation During Edit**
    - **Validates: Requirements 1.1, 1.3, 3.3**

- [ ] 2. Add validation and defensive checks
  - [ ] 2.1 Implement validateLinkGraph method in IndexManager
    - Check bidirectional consistency (forwardLinks ⟺ backLinks)
    - Check for dangling references (all slugs exist in titleIndex)
    - Check for duplicate entries in link arrays
    - Return { valid: boolean, errors: string[] }
    - _Requirements: 2.1, 2.4, 5.1, 5.2_
  
  - [ ] 2.2 Add validation calls at key points
    - Call validateLinkGraph in updateNoteTokensAndLinks after update
    - Call validateLinkGraph in saveIndexes before persisting
    - Call validateLinkGraph in loadIndexes after loading
    - Log validation errors with diagnostic information
    - _Requirements: 5.1, 5.2, 5.5_
  
  - [ ]* 2.3 Write unit tests for validation function
    - Test detection of bidirectional inconsistency
    - Test detection of dangling references
    - Test detection of duplicate entries
    - Test validation of valid graphs (should pass)
    - _Requirements: 2.1, 5.1, 5.2_
  
  - [ ]* 2.4 Write property test for bidirectional consistency
    - **Property 2: Bidirectional Consistency**
    - **Validates: Requirements 2.1, 2.4, 3.1, 3.4**

- [ ] 3. Checkpoint - Ensure core fix works
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 4. Set up property-based testing infrastructure
  - [ ] 4.1 Install fast-check library
    - Add fast-check to package.json devDependencies
    - Create __tests__/backlinks-properties.test.js
    - Set up basic test structure with 100 iterations
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_
  
  - [ ] 4.2 Implement test data generators
    - Create noteGraphArbitrary() generator for random note graphs
    - Create noteContentArbitrary() generator for random markdown content
    - Create linkOperationArbitrary() generator for add/remove link operations
    - Test generators produce valid data
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [ ] 5. Implement remaining property-based tests
  - [ ]* 5.1 Write property test for link removal consistency
    - **Property 3: Link Removal Consistency**
    - **Validates: Requirements 2.2, 3.2**
  
  - [ ]* 5.2 Write property test for note deletion cleanup
    - **Property 4: Note Deletion Cleanup**
    - **Validates: Requirements 2.3**
  
  - [ ]* 5.3 Write property test for round-trip persistence
    - **Property 5: Round-Trip Persistence**
    - **Validates: Requirements 1.5, 3.5**
  
  - [ ]* 5.4 Write property test for outbound links update only
    - **Property 6: Outbound Links Update Only**
    - **Validates: Requirements 1.2**
  
  - [ ]* 5.5 Write property test for persistence after edit
    - **Property 7: Persistence After Edit**
    - **Validates: Requirements 1.4**
  
  - [ ]* 5.6 Write property test for complete linkStats from API
    - **Property 8: Complete LinkStats from API**
    - **Validates: Requirements 4.1, 4.2, 4.3**
  
  - [ ]* 5.7 Write property test for validation before save
    - **Property 9: Validation Before Save**
    - **Validates: Requirements 5.1, 5.2**

- [ ] 6. Checkpoint - Ensure all property tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 7. Add validation to NotesService
  - [ ] 7.1 Implement validateLinkStats method in NotesService
    - Check all notes in titleIndex have linkStats entries
    - Check all linkStats entries have valid structure
    - Check inbound/outbound counts match array lengths
    - Return { valid: boolean, errors: string[] }
    - _Requirements: 4.1, 4.2, 4.3_
  
  - [ ] 7.2 Add validation to NotesService.updateNote
    - Validate linkStats before returning to frontend
    - Log validation results
    - If validation fails, attempt recovery or return error
    - _Requirements: 4.1, 4.2, 4.3_
  
  - [ ] 7.3 Add validation to NotesService.initialize
    - Validate indexes after loading
    - Log validation results
    - Attempt repair if validation fails
    - _Requirements: 5.5_
  
  - [ ]* 7.4 Write unit tests for NotesService validation
    - Test validateLinkStats with valid data
    - Test validateLinkStats with invalid data
    - Test updateNote returns valid linkStats
    - Test initialize validates and repairs if needed
    - _Requirements: 4.1, 4.2, 4.3, 5.5_

- [ ] 8. Simplify frontend state management
  - [ ] 8.1 Remove backup and recovery logic from renderer
    - Remove linkStatsBackup variable
    - Remove validateLinkStats function
    - Remove emergencyRefreshLinkStats function
    - Remove defensive checks in runAutosave
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
  
  - [ ] 8.2 Simplify refreshBacklinksPanel
    - Remove backup fallback logic
    - Remove incomplete linkStats checks
    - Trust backend linkStats directly
    - Simplify to single source of truth
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
  
  - [ ] 8.3 Simplify autosave and save handlers
    - Remove linkStats validation in runAutosave
    - Remove linkStats validation in saveBtn.onclick
    - Remove linkStats validation in createNoteBtn.onclick
    - Trust backend responses directly
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
  
  - [ ]* 8.4 Test UI with simplified code
    - Manually test note editing preserves backlinks in UI
    - Manually test autosave updates backlinks correctly
    - Manually test note creation updates backlinks
    - Verify no console errors or warnings
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

- [ ] 9. Add comprehensive logging and diagnostics
  - [ ] 9.1 Add detailed logging to IndexManager
    - Log all calls to updateNoteTokensAndLinks with before/after state
    - Log all calls to updateLinksForNote with link changes
    - Log all validation failures with diagnostic info
    - Include call stacks for debugging
    - _Requirements: 4.5, 5.3_
  
  - [ ] 9.2 Add detailed logging to NotesService
    - Log all linkStats operations (listNotes, saveNote, etc.)
    - Log validation results
    - Log recovery attempts
    - _Requirements: 4.5, 5.3_

- [ ] 10. Final checkpoint and verification
  - [ ] 10.1 Run all tests and verify they pass
    - Run unit tests
    - Run property-based tests (100+ iterations each)
    - Run integration tests
    - Verify no test failures
    - _Requirements: All_
  
  - [ ] 10.2 Manual testing of the complete flow
    - Create notes with links
    - Edit notes and verify backlinks preserved
    - Delete notes and verify cleanup
    - Restart app and verify persistence
    - _Requirements: All_
  
  - [ ] 10.3 Verify success criteria
    - All existing tests pass
    - All 9 property tests pass with 100+ iterations
    - Specific bug scenario is fixed
    - Validation detects corruption
    - Frontend code is simplified
    - No backlinks lost during usage
    - Round-trip persistence works
    - _Requirements: All_

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation
- Property tests validate universal correctness properties with 100+ iterations
- Unit tests validate specific examples and edge cases
- The implementation follows a phased approach: fix core bug → add validation → add comprehensive tests → simplify frontend
