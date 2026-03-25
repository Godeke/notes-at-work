# Outstanding Tasks (tasks.md)

## Core Features

- [X] **AutosaveManager**:  
  - Not yet wired to the UI (see README and renderer code).  
  - UI autosave is implemented via debounce in `renderer.js`, but not using `src/autosaveManager.js`.
  - Task: Integrate `AutosaveManager` class with the editor UI for robust autosave and debouncing.

- [X] **Attachment Management in UI**:  
  - Basic UI added: Attach button with file picker, saves image and inserts markdown reference.
  - Follow-up: progress indicator, non-image file handling, size limit config, multi-file drag & drop enhancements.

- [X] **Internal Link Suggestion**:  
  - Requirement: Suggest internal links when typing `[[` in the editor.
  - Task: Implement suggestion dropdown in editor when typing `[[`.

- [X] **Linked Notes Indicator in List**:  
  - Requirement: Show indicators for notes that are linked from other notes.
  - Task: Add backlink/linked note indicator in note list UI.

- [X] **Toolbar Features**:  
  - Added buttons: Bold, Italic, Heading (toggle), Link (prompt), Image (prompt).  
  - Logic inserted in `renderer.js` using selection wrap helpers.

- [ ] **Broken Link Detection**:  
  - Requirement: Detect and indicate broken `[[Note Title]]` links.
  - Task: Implement broken link detection and UI feedback.

## Testing

- [ ] **Unit Tests**:  
  - SlugManager, IndexManager, FileManager are covered.
  - Task: Add unit tests for LinkResolver, SearchManager, AutosaveManager, ImageHandler.

- [ ] **Integration Tests**:  
  - Attachments storage/retrieval not tested.
  - Task: Add integration tests for attachment handling and UI interactions.


## Electron Integration

- [ ] **Electron Menu: Rebuild Index**  
  - Requirement: "Tools → Rebuild Index" menu item with progress bar.
  - Task: Add Electron menu integration and progress feedback.

- [ ] **Deployment Security**
  - Status: `nodeIntegration` is disabled and `contextIsolation` is enabled; preload APIs in use.
  - Follow-up: Audit exposed APIs for least privilege; document security posture in README.

## Data Layer

- [ ] **Settings File (`settings.json`)**  
  - No code for reading/writing settings.json.
  - Task: Implement settings management (read/write/update).

- [ ] **Logseq Note Import**
  - Requirement: Import Logseq page notes into the native notes collection so they are searchable through the existing index.
  - Task: Add Logseq source validation for `pages/`, note import into `data/notes`, asset-copy/link-rewrite support for imported notes, and an `Import Logseq Notes...` flow with import reporting.

## UI

- [ ] **Tag Browsing UI** (Future Extension)
- [ ] **Graph View of Note Links** (Future Extension)
- [ ] **Export to HTML/PDF** (Future Extension)
