# Requirements Document

## Introduction

This document specifies the requirements for adding a delete note feature to the note-taking application. The feature will allow users to delete notes through the UI while ensuring all related data structures (backlinks, forward links, and indexes) are properly cleaned up to maintain data integrity.

## Glossary

- **Note**: A markdown file stored in the data/notes directory with a unique slug identifier
- **Slug**: The filename of a note without the .md extension, used as a unique identifier
- **Forward_Link**: A link from one note to another note, represented as [[target-slug]]
- **Backlink**: A reference tracking which notes link to a given note
- **Index_Manager**: The system component responsible for maintaining search indexes and link graphs
- **Link_Graph**: The bidirectional data structure tracking forward links and backlinks between notes
- **Title_Index**: A mapping from note slugs to their file paths
- **Content_Index**: A mapping from search tokens to notes containing those tokens
- **UI**: The renderer interface where users interact with notes

## Requirements

### Requirement 1: Delete Button UI

**User Story:** As a user, I want a delete button in the UI, so that I can remove notes I no longer need.

#### Acceptance Criteria

1. WHEN a note is open in the editor, THE UI SHALL display a delete button
2. WHEN no note is open, THE UI SHALL disable the delete button
3. WHEN the delete button is clicked, THE UI SHALL prompt the user for confirmation before proceeding
4. WHEN the user confirms deletion, THE System SHALL proceed with the deletion operation
5. WHEN the user cancels the confirmation, THE System SHALL abort the deletion and maintain the current state

### Requirement 2: Note File Deletion

**User Story:** As a user, I want deleted notes to be removed from the file system, so that they no longer occupy storage space.

#### Acceptance Criteria

1. WHEN a note is deleted, THE File_Manager SHALL remove the note file from the data/notes directory
2. WHEN a note file is deleted, THE System SHALL verify the file no longer exists
3. IF the note file cannot be deleted, THEN THE System SHALL return an error and abort the operation

### Requirement 3: Index Cleanup

**User Story:** As a system, I want all indexes updated when a note is deleted, so that search results remain accurate.

#### Acceptance Criteria

1. WHEN a note is deleted, THE Index_Manager SHALL remove the note's slug from the Title_Index
2. WHEN a note is deleted, THE Index_Manager SHALL remove all token references to the note from the Content_Index
3. WHEN a note is deleted, THE Index_Manager SHALL persist the updated indexes to disk
4. WHEN index cleanup completes, THE System SHALL verify no references to the deleted note remain in any index

### Requirement 4: Forward Links Cleanup

**User Story:** As a system, I want forward links from a deleted note removed, so that the link graph remains consistent.

#### Acceptance Criteria

1. WHEN a note is deleted, THE Index_Manager SHALL retrieve all forward links from the deleted note
2. WHEN forward links exist, THE Index_Manager SHALL remove the deleted note from each target note's backlinks array
3. WHEN a target note's backlinks array becomes empty, THE Index_Manager SHALL delete the empty backlinks entry
4. WHEN forward links cleanup completes, THE Index_Manager SHALL remove the deleted note's forward links entry

### Requirement 5: Backlinks Cleanup

**User Story:** As a system, I want backlinks to a deleted note removed, so that other notes no longer reference the non-existent note.

#### Acceptance Criteria

1. WHEN a note is deleted, THE Index_Manager SHALL retrieve all backlinks pointing to the deleted note
2. WHEN backlinks exist, THE Index_Manager SHALL remove the deleted note from each source note's forward links array
3. WHEN backlinks cleanup completes, THE Index_Manager SHALL remove the deleted note's backlinks entry
4. WHEN a note with backlinks is deleted, THE System SHALL update the link statistics for all affected notes

### Requirement 6: Link Graph Validation

**User Story:** As a system, I want the link graph validated after deletion, so that data integrity is maintained.

#### Acceptance Criteria

1. WHEN a note is deleted, THE Index_Manager SHALL validate the link graph for bidirectional consistency
2. WHEN validation detects errors, THE System SHALL log the errors with diagnostic information
3. WHEN validation passes, THE System SHALL confirm the link graph is consistent
4. THE Index_Manager SHALL verify no dangling references to the deleted note exist in forward links or backlinks

### Requirement 7: UI State Update

**User Story:** As a user, I want the UI to update after deleting a note, so that I see the current state of my notes.

#### Acceptance Criteria

1. WHEN a note is deleted, THE UI SHALL close the editor and clear the current note state
2. WHEN a note is deleted, THE UI SHALL refresh the note list to remove the deleted note
3. WHEN a note is deleted, THE UI SHALL update link statistics badges for all affected notes
4. WHEN a note is deleted, THE UI SHALL update the backlinks panel for any currently open note
5. WHEN deletion completes, THE UI SHALL display a confirmation message to the user

### Requirement 8: Error Handling

**User Story:** As a user, I want clear error messages if deletion fails, so that I understand what went wrong.

#### Acceptance Criteria

1. IF note deletion fails, THEN THE System SHALL return a descriptive error message
2. IF file deletion fails, THEN THE System SHALL abort the operation and preserve the note's index entries
3. IF index update fails, THEN THE System SHALL log the error and attempt to restore consistency
4. WHEN an error occurs, THE UI SHALL display the error message to the user

### Requirement 9: Attachment Cleanup

**User Story:** As a user, I want attachments deleted when their parent note is deleted, so that orphaned files don't accumulate.

#### Acceptance Criteria

1. WHEN a note with attachments is deleted, THE File_Manager SHALL identify all attachments in the note's attachment directory
2. WHEN attachments exist, THE File_Manager SHALL delete the note's attachment directory and all its contents
3. IF attachment deletion fails, THEN THE System SHALL log a warning but continue with note deletion
4. WHEN attachment cleanup completes, THE System SHALL verify the attachment directory no longer exists

### Requirement 10: Deletion Atomicity

**User Story:** As a system, I want deletion operations to be atomic, so that partial failures don't leave the system in an inconsistent state.

#### Acceptance Criteria

1. WHEN deletion begins, THE System SHALL perform all index updates before deleting the file
2. IF any index update fails, THEN THE System SHALL abort the deletion and preserve the note file
3. WHEN all index updates succeed, THE System SHALL proceed with file deletion
4. IF file deletion fails after index updates, THEN THE System SHALL log an error indicating inconsistent state
