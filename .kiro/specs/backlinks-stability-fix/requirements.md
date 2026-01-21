# Requirements Document

## Introduction

This specification addresses critical stability issues in the backlinks system of a markdown note-taking application. The primary issue is that backlinks are correctly built on application load but are lost when notes are edited and saved. This document defines the requirements to fix the root cause, add comprehensive testing, and improve system reliability.

## Glossary

- **Backlink**: A reference from one note to another, tracked bidirectionally. If Note A contains `[[note-b]]`, then Note B has a backlink from Note A.
- **IndexManager**: The core component responsible for maintaining search indexes and the backlinks graph.
- **forwardLinks**: A data structure mapping each note to the notes it links to (outbound links).
- **backLinks**: A data structure mapping each note to the notes that link to it (inbound links).
- **linkStats**: The complete link graph data structure containing both inbound and outbound link information for all notes.
- **updateNoteTokensAndLinks**: The incremental update method that should preserve inbound backlinks when a note is edited.
- **Renderer**: The frontend UI component that displays notes and backlinks to the user.

## Requirements

### Requirement 1: Preserve Inbound Backlinks During Note Edits

**User Story:** As a user, I want my backlinks to remain stable when I edit notes, so that I can rely on the backlinks system to navigate my knowledge base.

#### Acceptance Criteria

1. WHEN a note is edited and saved, THE IndexManager SHALL preserve all inbound backlinks pointing to that note
2. WHEN updateNoteTokensAndLinks is called for a note, THE IndexManager SHALL update only the note's outbound links and search tokens
3. WHEN a note's content is updated, THE IndexManager SHALL NOT clear or modify the backLinks entries for that note
4. WHEN indexes are saved after a note edit, THE backLinks data structure SHALL contain all previously existing inbound links for the edited note
5. WHEN indexes are reloaded from disk, THE backLinks data structure SHALL match the state before the reload

### Requirement 2: Maintain Backlinks Data Structure Integrity

**User Story:** As a developer, I want the backlinks data structures to maintain referential integrity, so that the system remains consistent and reliable.

#### Acceptance Criteria

1. WHEN a note A links to note B, THE forwardLinks SHALL contain B in A's entry AND THE backLinks SHALL contain A in B's entry
2. WHEN a link is removed from note A to note B, THE forwardLinks SHALL remove B from A's entry AND THE backLinks SHALL remove A from B's entry
3. WHEN a note is deleted, THE IndexManager SHALL remove all references to that note from both forwardLinks and backLinks
4. WHEN updateLinksForNote is called, THE IndexManager SHALL maintain bidirectional consistency between forwardLinks and backLinks
5. WHEN the system detects inconsistency in the link graph, THE IndexManager SHALL log a warning with diagnostic information

### Requirement 3: Validate Backlinks Through Property-Based Testing

**User Story:** As a developer, I want comprehensive property-based tests for the backlinks system, so that I can verify correctness across all possible input combinations.

#### Acceptance Criteria

1. FOR ALL valid note graphs, adding a link from A to B SHALL result in B's backlinks containing A
2. FOR ALL valid note graphs, removing a link from A to B SHALL result in B's backlinks not containing A
3. FOR ALL valid note graphs, editing a note SHALL preserve all existing inbound backlinks to that note
4. FOR ALL valid note graphs, the forwardLinks and backLinks structures SHALL be inverse relations of each other
5. FOR ALL valid note graphs, saving and reloading indexes SHALL produce identical link graph state

### Requirement 4: Provide Reliable Backend Link Statistics

**User Story:** As a frontend developer, I want the backend to provide reliable linkStats data, so that I can simplify the frontend state management and remove defensive workarounds.

#### Acceptance Criteria

1. WHEN listNotes is called, THE NotesService SHALL return complete and accurate linkStats for all notes
2. WHEN saveNote is called, THE NotesService SHALL return updated linkStats that include all preserved backlinks
3. WHEN linkStats are returned from any API, THE linkStats SHALL pass validation checks for completeness and consistency
4. WHEN the backend detects corrupted linkStats, THE NotesService SHALL attempt recovery from backup or rebuild
5. THE NotesService SHALL log all linkStats operations with sufficient detail for debugging

### Requirement 5: Add Defensive Checks and Early Detection

**User Story:** As a developer, I want the system to detect backlinks corruption early, so that I can identify and fix issues before they affect users.

#### Acceptance Criteria

1. WHEN updateNoteTokensAndLinks is called, THE IndexManager SHALL verify that inbound backlinks are preserved
2. WHEN saveIndexes is called, THE IndexManager SHALL validate the integrity of forwardLinks and backLinks
3. IF backlinks corruption is detected, THEN THE IndexManager SHALL log detailed diagnostic information including the call stack
4. IF backlinks corruption is detected, THEN THE IndexManager SHALL attempt to restore from a known good state
5. WHEN indexes are loaded, THE IndexManager SHALL validate the loaded data and repair if necessary

### Requirement 6: Simplify Frontend State Management

**User Story:** As a frontend developer, I want to remove complex backup and recovery logic from the renderer, so that the codebase is simpler and more maintainable.

#### Acceptance Criteria

1. WHEN the backend provides reliable linkStats, THE Renderer SHALL remove linkStatsBackup and emergency refresh logic
2. WHEN linkStats are received from the backend, THE Renderer SHALL trust the data without additional validation
3. WHEN the UI updates after a save, THE Renderer SHALL use the linkStats from the save response directly
4. THE Renderer SHALL remove all defensive checks and workarounds related to linkStats corruption
5. THE Renderer SHALL maintain a simple, single source of truth for linkStats

### Requirement 7: Document Backlinks System Architecture

**User Story:** As a developer, I want clear documentation of the backlinks system, so that I can understand and maintain the code effectively.

#### Acceptance Criteria

1. THE design document SHALL explain the purpose and structure of forwardLinks and backLinks
2. THE design document SHALL document the relationship between updateLinksForNote and updateNoteTokensAndLinks
3. THE design document SHALL provide examples of correct and incorrect usage patterns
4. THE design document SHALL include diagrams showing the data flow during note edits
5. THE design document SHALL document all invariants that must be maintained by the backlinks system
