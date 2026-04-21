# NotesAtWorkCopilot v1.1 Implementation Issue List

## Purpose

Turn the agreed `v1.1` scope into a concrete, execution-ready issue list without losing the surrounding roadmap context.

This document is the working implementation backlog for:

- `v1.1`: jump-to-context search, version history, conflict recovery, command palette
- `v1.2`: workflow-deepening features that build on the stronger foundation
- `later`: valuable additions that should not displace reliability and navigation work

## Product Priorities

These priorities should constrain implementation decisions for every issue in this plan:

- preserve fast, interruption-free typing
- preserve reliable Dropbox/external-write behavior
- preserve search quality while making search landing more precise
- preserve strong backlink navigation
- reduce visible UI clutter where keyboard-driven interaction can replace buttons

## Delivery Order

Recommended execution order for `v1.1`:

1. jump-to-context search results
2. version history storage and APIs
3. conflict-safe save semantics
4. conflict recovery UI
5. command palette

This order keeps risk under control:

- issue 1 adds user-visible value with low architectural risk
- issues 2 through 4 harden trust and data safety as one reliability track
- issue 5 should expose completed capabilities, not precede them

## v1.1 Issue List

Status key used below:

- `implemented`: landed in code and covered by at least baseline tests
- `in progress`: active implementation slice with some user-facing behavior already present
- `planned`: not started or not yet exposed in the product

### Issue 1: Add jump-to-context metadata to search results

**Status**

`implemented` as of 2026-04-20

**Goal**

Search results should carry enough structured location metadata to open the note at the most relevant heading, task, command, code block, or body match.

**Why now**

The search engine is already strong. The main missing piece is that the result does not land the user precisely where the match lives.

**Implementation**

- extend search document generation to retain source locations for:
  - headings
  - tasks
  - command lines
  - code blocks
  - body snippet matches or paragraph-level locations
- add a `jumpTarget` payload to search results
- keep a plain-text fallback path for results that do not have structured location metadata

**Likely code areas**

- `src/searchDocumentBuilder.js`
- `src/indexManager.js`
- `src/searchManager.js`

**Acceptance criteria**

- heading results include the heading location
- task results include the task line location
- command and code results include the matched line or block location
- body matches include a best-effort location that is better than "first occurrence in file"

**Dependencies**

- none

---

### Issue 2: Open search results at the exact matched context

**Status**

`implemented` as of 2026-04-20

**Goal**

The renderer should use structured jump metadata when opening a result, scroll to the exact location, and select the relevant range where practical.

**Why now**

Issue 1 only adds metadata. This issue converts that metadata into user-visible navigation precision.

**Implementation**

- extend `openNote()` to accept an optional jump target
- after note load, move the editor selection and scroll position to the jump target
- preserve existing fallback behavior when no exact location exists
- avoid breaking current result-open behavior for ordinary note opens

**Likely code areas**

- `renderer/renderer.js`

**Acceptance criteria**

- clicking a search result lands on the matching section, not a generic query match
- keyboard navigation through search results preserves correct landing behavior
- note opening without jump metadata behaves exactly as before

**Dependencies**

- issue 1

---

### Issue 3: Add note revision storage for local version history

**Status**

`implemented` as of 2026-04-20

**Goal**

Every real content change should create a recoverable local revision history for the note.

**Why now**

Version history is the foundation for safe recovery. Conflict recovery should not exist without durable local history.

**Implementation**

- create a local revision store scoped to the active collection
- capture note snapshots before overwrite when content changed
- keep retention bounded by count and/or age
- store enough metadata to support version-history listing and restore

**Likely code areas**

- `src/fileManager.js`
- `src/notesService.js`
- `main.js`

**Acceptance criteria**

- a note with multiple saves shows an ordered history
- history survives restart and collection switching
- restoring a revision creates a new current state without destroying history

**Dependencies**

- none

---

### Issue 4: Expose revision history APIs to the renderer

**Status**

`implemented` as of 2026-04-20

**Goal**

The renderer should be able to list revisions, inspect a revision, and restore one.

**Why now**

The storage layer is not useful until the UI can reach it through clean IPC boundaries.

**Implementation**

- add IPC handlers for:
  - listing note history
  - reading a revision
  - restoring a revision
- add preload bridge methods for the new revision endpoints
- define structured result shapes for success and failure

**Likely code areas**

- `main.js`
- `preload.js`
- `src/notesService.js`

**Acceptance criteria**

- the renderer can request history for the current note
- errors return structured results rather than ambiguous strings
- restoring a revision refreshes the current note state correctly

**Dependencies**

- issue 3

---

### Issue 5: Add conflict-aware save preconditions

**Status**

`implemented` as of 2026-04-20

**Goal**

Saving should fail safely if the file changed on disk after the note was loaded.

**Why now**

This is the key safety gap in a Dropbox or multi-writer environment. Without it, version history helps recovery after damage but does not prevent accidental overwrite.

**Implementation**

- capture base freshness when a note is opened
- send expected freshness with `save-note`
- compare expected freshness against current disk freshness before write
- return a structured conflict result rather than silently overwriting

**Likely code areas**

- `src/indexManager.js`
- `src/notesService.js`
- `main.js`
- `renderer/renderer.js`

**Acceptance criteria**

- saving a stale editor buffer does not silently overwrite newer disk content
- normal saves still complete with no added user friction
- conflict results are distinguishable from file-write failures

**Dependencies**

- none, but it pairs naturally with issues 3 and 4

---

### Issue 6: Change watcher behavior for dirty notes with external updates

**Status**

`implemented` as of 2026-04-20

**Goal**

External file changes should not automatically reload over a dirty in-memory note.

**Why now**

Conflict-safe save alone is not enough. The watcher path must also stop replacing the user view under active editing.

**Implementation**

- keep current auto-refresh behavior for clean notes
- for dirty notes, surface a pending external-change state instead of reloading
- make sure the current note remains editable until the user resolves the conflict or chooses another action

**Likely code areas**

- `main.js`
- `src/notesService.js`
- `renderer/renderer.js`

**Acceptance criteria**

- clean notes still refresh normally from external changes
- dirty notes do not silently reload
- the UI can tell the difference between "changed on disk" and "save conflict"

**Dependencies**

- issue 5 strongly recommended first

---

### Issue 7: Build a version history UI for the current note

**Status**

`implemented` as of 2026-04-20

**Goal**

Users should be able to inspect and restore note revisions from the app.

**Why now**

The persistence and IPC work needs a user-facing surface before the recovery flow can feel complete.

**Implementation**

- add a modal or panel for current-note history
- show timestamps and a concise preview per revision
- allow restore of a selected revision
- keep the initial UI simple and focused on clarity over diff sophistication

**Likely code areas**

- `renderer/index.html`
- `renderer/renderer.js`

**Acceptance criteria**

- current note history can be opened from the UI
- selecting a revision shows enough detail to identify it
- restoring a revision updates the current note and preserves history continuity

**Dependencies**

- issues 3 and 4

---

### Issue 8: Build conflict recovery UI and recovery actions

**Status**

`implemented` as of 2026-04-20

**Goal**

When a save conflict or external-change conflict occurs, the user should get a clear recovery path without losing work.

**Implementation**

- add a conflict modal that presents:
  - current editor content
  - latest disk content
  - base/opened version when available
- support pragmatic recovery actions:
  - keep mine as a new note
  - reload disk version
  - open history
  - continue with manual merge
- start with a simple manual-merge path rather than building a true three-way merge engine

**Likely code areas**

- `renderer/index.html`
- `renderer/renderer.js`
- `main.js`

**Acceptance criteria**

- a detected conflict produces a recovery UI instead of a generic error
- both user edits and disk edits remain recoverable
- the recovery path does not force an immediate destructive choice

**Dependencies**

- issues 4, 5, 6, and 7

---

### Issue 9: Generalize the current search modal into a command palette

**Status**

`implemented` as of 2026-04-20

**Goal**

Add a command palette for app actions without overloading the existing note-search surface.

**Why now**

The app already has a strong note-search dialog and a main-process menu-command channel. Keeping them separate preserves clarity: search should search notes, while the palette should run commands.

**Implementation**

- keep `Ctrl+K` focused on note search
- add a separate `Ctrl+P` command palette for app actions
- define palette actions in data rather than scattering them through event handlers
- keep the two overlays visually consistent even though they serve different jobs

**Likely code areas**

- `renderer/index.html`
- `renderer/renderer.js`
- `main.js`

**Acceptance criteria**

- `Ctrl+P` opens the palette
- `Ctrl+K` continues to open note search
- notes and commands no longer compete inside the same overlay
- the palette can trigger core actions without mouse interaction

**Dependencies**

- none, but more valuable after issues 1 through 8

---

### Issue 10: Move selected toolbar/sidebar actions behind the command palette

**Status**

`implemented` as of 2026-04-20

**Goal**

Use the palette to simplify visible UI without removing important discoverability too early.

**Implementation**

- identify actions that can become palette-first
- reduce redundant visible controls carefully
- keep essential note editing and collection actions easy to discover

**Likely code areas**

- `renderer/index.html`
- `renderer/renderer.js`

**Acceptance criteria**

- at least a small set of actions can be reached faster from the keyboard than from chrome
- visible UI becomes simpler without harming onboarding
- search and palette shortcuts do not conflict with existing editor shortcuts

**Dependencies**

- issue 9

## Suggested v1.1 Milestone Grouping

### Milestone A: Search Landing

- issue 1
- issue 2

### Milestone B: Local History

- issue 3
- issue 4
- issue 7

### Milestone C: Conflict Safety

- issue 5
- issue 6
- issue 8

### Milestone D: Keyboard Navigation and UI Cleanup

- issue 9
- issue 10

## v1.2 Backlog

These should be kept visible, but should not displace `v1.1` reliability and navigation work.

### v1.2 Issue A: Add inline `[[link]]` suggestions while typing

- bias suggestions toward recent notes and exact title matches
- integrate with the current editor interaction model without introducing latency

### v1.2 Issue B: Build a richer backlink explorer

- show parent, child, sibling, orphan, and inbound-link relationships in one place
- keep it secondary to the main editor flow

### v1.2 Issue C: Add search filters and saved searches

- filter by title, content, note type, backlinks, attachments, and collection source
- allow saved search views for recurring workflows

### v1.2 Issue D: Add ranking controls and search tuning

- improve title exact-match weighting
- incorporate recency and structural context
- surface stable, predictable ranking behavior

### v1.2 Issue E: Add templates and quick capture

- daily note
- meeting note
- project note
- person note
- one-step quick capture flow

## Later Backlog

These remain good ideas, but are intentionally deprioritized.

### Later Issue A: Pinned and recent workspaces

- workspace switching and "resume where I left off" polish

### Later Issue B: Structured metadata

- tags, status, owner, date, and metadata-aware navigation

### Later Issue C: Import and export polish

- Obsidian and Logseq interoperability
- attachment cleanup and link repair

### Later Issue D: Graph or map view

- useful only if kept secondary to the fast text workflow

## Testing Expectations

Every `v1.1` issue should include tests where practical. Minimum expectations:

- unit tests for search metadata generation and save/history logic
- integration tests for save conflict and restore behavior
- Playwright coverage for:
  - search jump landing
  - version history open and restore
  - conflict recovery flow
  - command palette keyboard flow

## Recommended First Tickets

If work starts immediately, begin with:

1. issue 1: add jump-to-context metadata to search results
2. issue 2: open search results at the exact matched context
3. issue 3: add note revision storage for local version history

That sequence delivers visible value quickly while opening the path for the harder reliability work.
