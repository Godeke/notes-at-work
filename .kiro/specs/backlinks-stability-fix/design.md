# Design Document: Backlinks Stability Fix

## Overview

This design addresses the critical issue where backlinks are lost during note edits in the markdown note-taking application. The root cause is in the `IndexManager.updateNoteTokensAndLinks` method, which incorrectly clears inbound backlinks when updating a note's search tokens and outbound links.

The fix involves:
1. Correcting the incremental update logic to preserve inbound backlinks
2. Adding comprehensive property-based tests to verify backlinks invariants
3. Implementing defensive checks and validation
4. Simplifying frontend state management by making the backend more reliable

## Architecture

### Current System

The backlinks system uses two complementary data structures:

```
forwardLinks: Map<slug, slug[]>  // page -> pages it links to (outbound)
backLinks: Map<slug, slug[]>     // page -> pages that link to it (inbound)
```

These structures are maintained by:
- `updateLinksForNote(notePath, content)`: Updates both structures when a note's links change
- `updateNoteTokensAndLinks(notePath, title, content)`: Incremental update for search tokens and links
- `rebuildIndexes()`: Full rebuild from scratch

### The Problem

The current `updateNoteTokensAndLinks` implementation has a critical flaw:

```javascript
updateNoteTokensAndLinks(notePath, title, content) {
  // ... token update logic ...
  
  // BUG: This calls updateLinksForNote which may clear backLinks[slug]
  this.updateLinksForNote(notePath, content);
}
```

When `updateLinksForNote` is called during an incremental update, it processes the note's outbound links correctly but doesn't account for the fact that the note's inbound backlinks (stored in `backLinks[slug]`) should be preserved. The issue is subtle because `updateLinksForNote` is designed to work correctly during full rebuilds but fails during incremental updates.

### Root Cause Analysis

Looking at the `updateLinksForNote` implementation:

```javascript
updateLinksForNote(notePath, content) {
  const pageName = path.basename(notePath, '.md');
  const newForwardLinks = this.extractLinks(content);
  const currentForwardLinks = this.forwardLinks[pageName] || [];
  
  // Ensure arrays exist
  if (!this.forwardLinks[pageName]) this.forwardLinks[pageName] = [];
  if (!this.backLinks[pageName]) this.backLinks[pageName] = [];  // BUG: This line!
  
  // ... rest of the logic ...
}
```

The bug is on the line `if (!this.backLinks[pageName]) this.backLinks[pageName] = [];`. This line initializes `backLinks[pageName]` to an empty array if it doesn't exist. However, during an incremental update, `backLinks[pageName]` SHOULD exist and contain the inbound links from other notes. By initializing it to an empty array, we're not clearing it, but the logic doesn't preserve it either.

The actual issue is more subtle: the method doesn't distinguish between "this note's backlinks" (inbound - should be preserved) and "this note's forward links" (outbound - should be updated). The initialization line is defensive but the real problem is that there's no explicit preservation of inbound backlinks.

## Components and Interfaces

### IndexManager

**Modified Methods:**

1. `updateNoteTokensAndLinks(notePath, title, content)`
   - Purpose: Incrementally update search tokens and outbound links for a note
   - Fix: Explicitly preserve inbound backlinks before calling updateLinksForNote
   - Validation: Verify inbound backlinks are unchanged after update

2. `updateLinksForNote(notePath, content)`
   - Purpose: Update forwardLinks and backLinks based on note content
   - Fix: Add parameter to indicate whether to preserve inbound backlinks
   - Validation: Check bidirectional consistency after update

3. `saveIndexes()`
   - Purpose: Persist indexes to disk
   - Enhancement: Add validation before saving
   - Validation: Verify link graph integrity

4. `loadIndexes()`
   - Purpose: Load indexes from disk
   - Enhancement: Add validation after loading
   - Validation: Verify loaded data is consistent

**New Methods:**

1. `validateLinkGraph()`
   - Purpose: Check integrity of forwardLinks and backLinks
   - Returns: { valid: boolean, errors: string[] }
   - Checks:
     - Bidirectional consistency (if A links to B, B's backlinks include A)
     - No dangling references (all referenced slugs exist in titleIndex)
     - No duplicate entries in link arrays

2. `preserveInboundBacklinks(slug)`
   - Purpose: Save current inbound backlinks for a note before update
   - Returns: string[] (array of slugs that link to this note)
   - Used by: updateNoteTokensAndLinks

3. `restoreInboundBacklinks(slug, preserved)`
   - Purpose: Restore inbound backlinks after update
   - Parameters: slug (string), preserved (string[])
   - Used by: updateNoteTokensAndLinks

### NotesService

**Modified Methods:**

1. `updateNote(relPath, bodyContent)`
   - Enhancement: Add validation of linkStats before returning
   - Enhancement: Add detailed logging of backlinks state
   - Returns: Validated linkStats

2. `initialize()`
   - Enhancement: Validate indexes after loading
   - Enhancement: Log validation results

**New Methods:**

1. `validateLinkStats(linkStats)`
   - Purpose: Verify linkStats are complete and consistent
   - Returns: { valid: boolean, errors: string[] }
   - Checks:
     - All notes in titleIndex have linkStats entries
     - All linkStats entries have valid structure
     - Inbound/outbound counts match array lengths

### Renderer (Frontend)

**Simplifications:**

1. Remove `linkStatsBackup` variable
2. Remove `validateLinkStats()` function
3. Remove `emergencyRefreshLinkStats()` function
4. Simplify `runAutosave()` to trust backend linkStats
5. Simplify `refreshBacklinksPanel()` to remove defensive checks

## Data Models

### Link Graph Structure

```javascript
{
  forwardLinks: {
    "note-a": ["note-b", "note-c"],  // note-a links to note-b and note-c
    "note-b": ["note-c"],             // note-b links to note-c
    "note-c": []                      // note-c has no outbound links
  },
  backLinks: {
    "note-a": [],                     // no notes link to note-a
    "note-b": ["note-a"],             // note-a links to note-b
    "note-c": ["note-a", "note-b"]    // note-a and note-b link to note-c
  }
}
```

### Invariants

The following invariants MUST hold at all times:

1. **Bidirectional Consistency**: For all notes A and B, if B is in forwardLinks[A], then A must be in backLinks[B]
2. **Inverse Consistency**: For all notes A and B, if A is in backLinks[B], then B must be in forwardLinks[A]
3. **No Duplicates**: No slug appears more than once in any forwardLinks or backLinks array
4. **Valid References**: All slugs in forwardLinks and backLinks must exist in titleIndex
5. **Preservation During Edit**: When a note is edited, its inbound backlinks (backLinks[slug]) must remain unchanged

### LinkStats Format

```javascript
{
  "note-slug": {
    outbound: 2,                      // count of outbound links
    outboundTo: ["note-b", "note-c"], // slugs this note links to
    inbound: 1,                       // count of inbound links
    inboundFrom: ["note-a"]           // slugs that link to this note
  }
}
```


## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Inbound Backlinks Preservation During Edit

*For any* note graph and any note N, when N is edited (content changed) and updateNoteTokensAndLinks is called, the set of notes that link to N (backLinks[N]) should remain unchanged.

**Validates: Requirements 1.1, 1.3, 3.3**

### Property 2: Bidirectional Consistency

*For any* note graph, for all notes A and B, if B is in forwardLinks[A], then A must be in backLinks[B], and vice versa.

**Validates: Requirements 2.1, 2.4, 3.1, 3.4**

### Property 3: Link Removal Consistency

*For any* note graph where note A links to note B, when the link is removed (A's content no longer contains [[B]]), then B should not be in forwardLinks[A] and A should not be in backLinks[B].

**Validates: Requirements 2.2, 3.2**

### Property 4: Note Deletion Cleanup

*For any* note graph and any note N, when N is deleted, then N should not appear in any forwardLinks or backLinks arrays, and forwardLinks[N] and backLinks[N] should not exist.

**Validates: Requirements 2.3**

### Property 5: Round-Trip Persistence

*For any* valid link graph state, saving the indexes to disk and then loading them back should produce an identical link graph state (forwardLinks and backLinks should be equal).

**Validates: Requirements 1.5, 3.5**

### Property 6: Outbound Links Update Only

*For any* note N with existing inbound and outbound links, when updateNoteTokensAndLinks is called with new content, the outbound links (forwardLinks[N]) should reflect the new content, but the inbound links (backLinks[N]) should remain unchanged.

**Validates: Requirements 1.2**

### Property 7: Persistence After Edit

*For any* note N with inbound backlinks, when N is edited, updateNoteTokensAndLinks is called, and indexes are saved, then loading the indexes should show the same inbound backlinks for N.

**Validates: Requirements 1.4**

### Property 8: Complete LinkStats from API

*For any* note graph, when listNotes or saveNote is called, the returned linkStats should contain entries for all notes in titleIndex, and each entry should have valid structure (outbound, outboundTo, inbound, inboundFrom fields with correct types).

**Validates: Requirements 4.1, 4.2, 4.3**

### Property 9: Validation Before Save

*For any* link graph state, when saveIndexes is called, the validation function should be invoked and should detect any inconsistencies in the link graph before persisting to disk.

**Validates: Requirements 5.1, 5.2**

## Error Handling

### Validation Failures

When `validateLinkGraph()` detects inconsistencies:

1. Log detailed error information including:
   - Which invariant was violated
   - The specific notes involved
   - The current state of forwardLinks and backLinks for affected notes
   - Call stack to identify where the corruption occurred

2. Attempt recovery:
   - If corruption is minor (e.g., duplicate entries), clean up automatically
   - If corruption is major (e.g., broken bidirectional consistency), attempt to rebuild from note files
   - If rebuild fails, preserve current state and alert user

3. Return validation result:
   ```javascript
   {
     valid: false,
     errors: [
       "Bidirectional consistency violated: note-a links to note-b but note-b's backlinks don't include note-a",
       "Dangling reference: note-c in forwardLinks but not in titleIndex"
     ]
   }
   ```

### Corruption Detection

The system should detect corruption at these points:

1. **After updateNoteTokensAndLinks**: Verify inbound backlinks are preserved
2. **Before saveIndexes**: Validate entire link graph
3. **After loadIndexes**: Validate loaded data
4. **In NotesService.updateNote**: Validate linkStats before returning to frontend

### Recovery Strategies

1. **Preserve-and-Restore**: Save inbound backlinks before update, restore after
2. **Validation-and-Repair**: Detect issues and fix automatically when possible
3. **Rebuild-from-Source**: If corruption is severe, rebuild link graph from note files
4. **Backup-and-Rollback**: Keep previous good state and rollback if validation fails

## Testing Strategy

### Dual Testing Approach

This feature requires both unit tests and property-based tests:

- **Unit tests**: Verify specific scenarios, edge cases, and error conditions
- **Property tests**: Verify universal properties across all possible note graphs

Both are complementary and necessary for comprehensive coverage. Unit tests catch concrete bugs in specific scenarios, while property tests verify general correctness across many randomly generated inputs.

### Property-Based Testing Configuration

We will use **fast-check** (JavaScript property-based testing library) with the following configuration:

- **Minimum 100 iterations** per property test (due to randomization)
- Each property test must reference its design document property
- Tag format: `// Feature: backlinks-stability-fix, Property N: [property text]`
- Each correctness property must be implemented by a SINGLE property-based test

### Test Organization

```
__tests__/
  backlinks-properties.test.js    # Property-based tests for all 9 properties
  backlinks-unit.test.js          # Unit tests for specific scenarios
  backlinks-integration.test.js   # Integration tests with NotesService
```

### Property Test Examples

**Property 1: Inbound Backlinks Preservation**
```javascript
// Feature: backlinks-stability-fix, Property 1: Inbound backlinks preservation during edit
test('editing a note preserves its inbound backlinks', () => {
  fc.assert(
    fc.property(
      noteGraphArbitrary(),
      fc.string(),
      (graph, newContent) => {
        // Setup: create note graph
        // Action: edit a random note
        // Verify: inbound backlinks unchanged
      }
    ),
    { numRuns: 100 }
  );
});
```

**Property 2: Bidirectional Consistency**
```javascript
// Feature: backlinks-stability-fix, Property 2: Bidirectional consistency
test('forwardLinks and backLinks are inverse relations', () => {
  fc.assert(
    fc.property(
      noteGraphArbitrary(),
      (graph) => {
        // Verify: for all A, B: B in forwardLinks[A] ⟺ A in backLinks[B]
      }
    ),
    { numRuns: 100 }
  );
});
```

### Unit Test Coverage

Unit tests should cover:

1. **Specific bug scenario**: The exact scenario that caused the original bug
2. **Edge cases**: Empty graphs, single note, no links, circular links
3. **Error conditions**: Corrupted data, missing files, invalid input
4. **Integration points**: NotesService API responses, file system operations
5. **Recovery scenarios**: Validation failures, corruption detection, repair attempts

### Test Data Generators

For property-based tests, we need generators for:

1. **Note graphs**: Random collections of notes with random links
2. **Note content**: Random markdown with random [[links]]
3. **Edit operations**: Add link, remove link, change content
4. **Corruption scenarios**: Invalid link graphs for testing validation

Example generator:
```javascript
const noteGraphArbitrary = () => fc.record({
  notes: fc.array(fc.record({
    slug: fc.stringOf(fc.char(), { minLength: 1, maxLength: 20 }),
    content: fc.string()
  }), { minLength: 1, maxLength: 10 }),
  links: fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 20 })
});
```

## Implementation Plan

### Phase 1: Fix Core Issue (High Priority)

1. Modify `updateNoteTokensAndLinks` to preserve inbound backlinks
2. Add validation to detect the bug
3. Add unit test for the specific bug scenario
4. Verify fix with existing tests

### Phase 2: Add Validation and Defensive Checks (High Priority)

1. Implement `validateLinkGraph()` method
2. Add validation calls at key points
3. Implement error logging with diagnostics
4. Add unit tests for validation

### Phase 3: Property-Based Testing (Medium Priority)

1. Set up fast-check library
2. Implement test data generators
3. Write property tests for all 9 properties
4. Run tests with 100+ iterations each

### Phase 4: Simplify Frontend (Low Priority)

1. Remove backup and recovery logic from renderer
2. Remove validation logic from renderer
3. Simplify state management
4. Test UI with simplified code

### Phase 5: Documentation (Low Priority)

1. Add inline code comments
2. Update README with architecture overview
3. Add diagrams to design document
4. Document all invariants

## Diagrams

### Data Flow During Note Edit

```mermaid
sequenceDiagram
    participant User
    participant Renderer
    participant NotesService
    participant IndexManager
    participant FileSystem

    User->>Renderer: Edit note content
    Renderer->>NotesService: saveNote(path, content)
    NotesService->>FileSystem: Write updated content
    NotesService->>IndexManager: updateNoteTokensAndLinks(path, title, content)
    
    Note over IndexManager: CRITICAL: Preserve inbound backlinks
    IndexManager->>IndexManager: preserveInboundBacklinks(slug)
    IndexManager->>IndexManager: Update search tokens
    IndexManager->>IndexManager: updateLinksForNote(path, content)
    IndexManager->>IndexManager: restoreInboundBacklinks(slug, preserved)
    IndexManager->>IndexManager: validateLinkGraph()
    
    IndexManager->>FileSystem: saveIndexes()
    IndexManager-->>NotesService: Updated link graph
    NotesService-->>Renderer: { ok: true, linkStats: {...} }
    Renderer->>Renderer: Update UI with linkStats
```

### Link Graph Invariants

```mermaid
graph LR
    A[Note A] -->|forwardLinks| B[Note B]
    B -->|backLinks| A
    A -->|forwardLinks| C[Note C]
    C -->|backLinks| A
    B -->|forwardLinks| C
    C -->|backLinks| B
    
    style A fill:#e1f5ff
    style B fill:#e1f5ff
    style C fill:#e1f5ff
```

**Invariant**: Every forward link must have a corresponding back link, and vice versa.

## Success Criteria

The implementation is successful when:

1. ✅ All existing tests pass
2. ✅ All 9 property-based tests pass with 100+ iterations
3. ✅ The specific bug scenario (editing a note loses its backlinks) is fixed
4. ✅ Validation detects and logs any link graph corruption
5. ✅ Frontend code is simplified (backup/recovery logic removed)
6. ✅ No backlinks are lost during normal usage (verified by property tests)
7. ✅ Round-trip persistence works correctly (save/load preserves link graph)
8. ✅ All invariants are documented and enforced
