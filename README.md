# NotesAtWorkCopilot - Prototype

This repository contains a minimal prototype of core modules for a markdown-based local-first note app.

Quick working reference:
- [`MARKDOWN-REFERENCE.md`](./docs/reference/MARKDOWN-REFERENCE.md) documents the Markdown actually supported by this app's editor/preview.

What I added:
- `src/fileManager.js` - create/read/update/delete notes and attachments
- `src/slugManager.js` - slugify and ensure unique slugs
- `src/indexManager.js` - build and query title/content indexes
- `src/searchManager.js` - combined search wrapper
- `src/linkResolver.js` - resolve [[Internal Links]] (prototype)
- `src/autosaveManager.js` - debounced autosave logic (not yet wired to UI)
- `src/imageHandler.js` - attachment and linked image helpers
- `cli/rebuild-index.js` - CLI entry to rebuild indexes
- Jest unit tests for slug and index manager
 - Minimal Electron prototype (`main.js`, `preload.js`, `renderer/`)

How to safely update packages (avoiding the most blatent supply chain attacks):
`npm install -g npm-check-updates`  - Once, installs the ncu utility.
`ncu --cooldown 15` - Lists updates
`ncu --cooldown 15 -u` - Updates the package.json those valid packages.
`npm install` - Instead of npm update, which would pull the bleeding edge.

How to run tests:

```powershell
npm install
npm test
```

How to rebuild indexes manually:

```powershell
npm run rebuild-index
```

Run the Electron prototype:

```powershell
npm install
npm start
```

Notes directory will be created at `./data/notes` on first note creation.

Production installer build:

```powershell
npm install
npm run dist
```

Installer output is written to `./dist`. Packaged builds create their default writable collection under the app's Electron `userData` directory instead of the installation folder.
