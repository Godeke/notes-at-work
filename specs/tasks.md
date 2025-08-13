# Outstanding Tasks (tasks.md)

## Core Features

- [X] **AutosaveManager**:  
  - Not yet wired to the UI (see README and renderer code).  
  - UI autosave is implemented via debounce in `renderer.js`, but not using `src/autosaveManager.js`.
  - Task: Integrate `AutosaveManager` class with the editor UI for robust autosave and debouncing.

- [ ] **Attachment Management in UI**:  
  - No UI for uploading or inserting attachments/images.
  - Task: Add UI controls for image/attachment upload and insertion.

- [ ] **Internal Link Suggestion**:  
  - Requirement: Suggest internal links when typing `[[` in the editor.
  - Task: Implement suggestion dropdown in editor when typing `[[`.

- [ ] **Linked Notes Indicator in List**:  
  - Requirement: Show indicators for notes that are linked from other notes.
  - Task: Add backlink/linked note indicator in note list UI.

- [ ] **Toolbar Features**:  
  - Toolbar should support bold, italic, heading, link, image.
  - Task: Add formatting buttons to the editor toolbar.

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
  - For prototyping, `nodeIntegration` is enabled and `contextIsolation` is disabled in Electron.
  - Task: Remove `nodeIntegration: true` and restore `contextIsolation: true` before production release. Refactor renderer to use only preload-exposed APIs.

## Data Layer

- [ ] **Settings File (`settings.json`)**  
  - No code for reading/writing settings.json.
  - Task: Implement settings management (read/write/update).

## UI

- [ ] **Tag Browsing UI** (Future Extension)
- [ ] **Graph View of Note Links** (Future Extension)
- [ ] **Export to HTML/PDF** (Future Extension)
