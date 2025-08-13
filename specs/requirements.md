# Developer Specification: Markdown-Based Note Taking Tool

## 1. Overview
This specification describes the architecture, modules, data structures, and operational requirements for a **local-first, Git-friendly Markdown note-taking app**.  
The app is built with **Electron**, uses the **file system** for primary storage, and maintains **rebuildable JSON search indexes** for rapid retrieval.

---

## 2. Technology Stack
- **Frontend**:  
  - Electron renderer process with HTML/CSS/JavaScript  
  - Framework: React (or vanilla JS if preferred)  
  - Markdown rendering via `markdown-it` or similar  
  - Syntax highlighting via `highlight.js`  
- **Backend (within Electron main process)**:  
  - Node.js (built-in fs, path modules)  
  - Optional: `chokidar` for file watching and live index updates  
- **Packaging**:  
  - `electron-builder` for Windows, macOS, Linux builds

---

## 3. Directory Structure (Data Layer)
```
/data
    /notes
        {slugified-title}.md
    /attachments
        {note-slug}/
            image.png
            diagram.svg
    /indexes
        title_index.json
        content_index.json
    /config
        settings.json
```

---

## 4. Data Models

### 4.1 Note File Format
Each note is a Markdown file (`.md`) with optional YAML front matter.

```yaml
---
title: Meeting Notes 2025-01-10
created_at: 2025-01-10T14:30:00Z
updated_at: 2025-01-10T15:45:00Z
tags: [projectX, meeting]
---
# Meeting Notes - Jan 10, 2025

Discussion points:
- Project updates
- Next sprint planning
```

---

### 4.2 Index File Format

#### `title_index.json`
```json
{
  "meeting-notes-2025-01-10": "notes/meeting-notes-2025-01-10.md",
  "project-plan": "notes/project-plan.md"
}
```

#### `content_index.json`
```json
{
  "project": ["notes/project-plan.md", "notes/meeting-notes-2025-01-10.md"],
  "sprint": ["notes/meeting-notes-2025-01-10.md"]
}
```

---

### 4.3 Settings File Format
```json
{
  "theme": "light",
  "autosave_interval_ms": 2000,
  "notes_directory": "./data/notes",
  "attachments_directory": "./data/attachments",
  "indexes_directory": "./data/indexes"
}
```

---

## 5. Core Modules

### 5.1 FileManager
**Responsibilities**:
- Create, read, update, delete note files.
- Manage attachment directories and files.
- Ensure atomic writes for autosave.

**Functions**:
```ts
createNote(title: string, content: string): Promise<string>
readNote(filepath: string): Promise<{title: string, content: string, metadata: object}>
updateNote(filepath: string, newContent: string): Promise<void>
deleteNote(filepath: string): Promise<void>
saveAttachment(noteSlug: string, fileBuffer: Buffer, filename: string): Promise<string>
```

---

### 5.2 SlugManager
**Responsibilities**:
- Convert note titles to filesystem-safe slugs.
- Handle collisions.

**Functions**:
```ts
slugify(title: string): string
ensureUniqueSlug(slug: string): string
```

---

### 5.3 IndexManager
**Responsibilities**:
- Build and update title/content indexes.
- Provide search API.
- Allow full rebuild from disk.

**Functions**:
```ts
addToIndex(notePath: string, title: string, content: string): void
removeFromIndex(notePath: string): void
searchByTitle(query: string): string[] // returns file paths
searchByContent(query: string): string[] // returns file paths
rebuildIndexes(): Promise<void>
```

**Indexing Strategy**:
- Split content into lowercase keywords.
- Remove stop words (optional).
- Store mappings in JSON files.

---

### 5.4 SearchManager
**Responsibilities**:
- Provide combined search across titles and contents.
- Support partial matches and exact phrase matches.

**Functions**:
```ts
search(query: string): {titleMatches: string[], contentMatches: string[]}
```

---

### 5.5 AutosaveManager
**Responsibilities**:
- Watch for editor changes.
- Save to disk at set intervals (default 2 seconds) or on blur.
- Ensure minimal disk writes (debouncing).

**Functions**:
```ts
startAutosave(noteId: string, editorInstance: any): void
stopAutosave(noteId: string): void
```

---

### 5.6 LinkResolver
**Responsibilities**:
- Parse `[[Note Title]]` links and resolve to note paths.
- Detect broken links.

**Functions**:
```ts
resolveInternalLink(linkText: string): string | null
listBacklinks(notePath: string): string[]
```

---

### 5.7 ImageHandler
**Responsibilities**:
- Insert Markdown image syntax for linked or attached images.
- Store attachments in note-specific directories.

**Functions**:
```ts
insertLinkedImage(notePath: string, imageUrl: string): void
insertAttachmentImage(notePath: string, fileBuffer: Buffer, filename: string): void
```

---

## 6. UI Requirements

### 6.1 Note List View
- Search bar with live results.
- List sorted by last modified.
- Indicators for linked notes.

### 6.2 Editor View
- Markdown editor with live preview.
- Toolbar: bold, italic, heading, link, image.
- Internal link suggestion when typing `[[`.

### 6.3 Preview View
- Render Markdown with syntax highlighting.
- Clickable internal links.

---

## 7. Search Implementation

**Approach**:
- Maintain in-memory index loaded from `/indexes` JSON.
- On note creation/update:
  - Update index immediately.
  - Save JSON index to disk.
- For rebuild:
  - Scan `/notes`
  - Extract title and tokenize content
  - Save `title_index.json` and `content_index.json`

---

## 8. Electron Integration

- **Main Process**:
  - File system access
  - IPC handlers for CRUD operations
  - Launch/rebuild index operations

- **Renderer Process**:
  - React UI for editing and searching
  - Communicates via IPC

---

## 9. Rebuild Index Command
### CLI:
```bash
noteapp rebuild-index
```
### Electron Menu:
- "Tools → Rebuild Index"
- Shows progress bar during scan.

---

## 10. Failure Modes & Recovery
- If index files are missing/corrupted:
  - Automatically trigger rebuild.
- If autosave fails:
  - Log to console and retry after 1s.
- No operation should cause data loss in `/notes` without explicit delete.

---

## 11. Testing Requirements
- Unit tests for:
  - Slug generation
  - Index building/search
  - Internal link resolution
- Integration tests:
  - Creating notes updates index
  - Searching returns correct results
  - Attachments stored/retrieved properly

---

## 12. Non-Goals
- Real-time multi-user sync
- Cloud storage integration
- Database dependency

---

## 13. Future Extensions
- Tag browsing UI
- Graph view of note links
- Export to HTML/PDF
