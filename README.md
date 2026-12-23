# NotesAtWork

This repository contains the core modules for a markdown-based local-first note app.

Quick working reference:
- [`MARKDOWN-REFERENCE.md`](./docs/reference/MARKDOWN-REFERENCE.md) documents the Markdown actually supported by this app's editor/preview.

What I added:
- `src/fileManager.js` - create/read/update/delete notes and attachments
- `src/slugManager.js` - slugify and ensure unique slugs
- `src/indexManager.js` - build and query title/content indexes
- `src/searchManager.js` - combined search wrapper
- `src/linkResolver.js` - resolve [[Internal Links]]
- `src/autosaveManager.js` - debounced autosave logic (not yet wired to UI)
- `src/imageHandler.js` - attachment and linked image helpers
- `cli/rebuild-index.js` - CLI entry to rebuild indexes
- Jest unit tests for slug and index manager
 - Electron app shell (`main.js`, `preload.js`, `renderer/`)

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

Search matches word forms (`planning` finds `planned`) and common synonyms (`absent` finds `missing`) in prose notes. To add words your team uses, create `data/synonyms.txt` in the collection folder with one group per line:

```text
# Single words only, separated by commas
ticket, case, issue
prod, production, live
```

The app and the MCP server read the file at the next search, so edits need no restart or index rebuild.

How to rebuild indexes manually:

```powershell
npm run rebuild-index
```

Run the MCP server for local MCP clients:

```powershell
npm run mcp
```

By default the stdio server uses the configured current collection, falling back to the working directory. Set `NOTES_COLLECTION` to point it at a specific collection folder.

The Electron app also exposes a command palette action, `Start / Stop MCP Server`, for clients that can connect to a local HTTP or SSE MCP endpoint. It starts a localhost server and logs the URLs:

- JSON-RPC HTTP endpoint: `http://127.0.0.1:<port>/mcp`
- SSE endpoint: `http://127.0.0.1:<port>/sse`

The default port is `37987`. Set `NOTES_AT_WORK_MCP_PORT` before launching the app to request a specific port.
The HTTP/SSE server requires a bearer token. The app creates it once and keeps it in `mcp-token.enc` in its user data folder, encrypted by the operating system, so a configured client keeps working after the app restarts. If secure storage is unavailable, the token lasts only until the app closes. Use the app's MCP configuration dialog to copy a URL and authorization header containing the token, or choose **New Token** there to replace it and disconnect current clients; unauthenticated requests are rejected. Stdio MCP does not require this token.

Run the Electron app:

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

The packaged app asks GitHub for the latest release when it starts and offers to open the download page if there is a newer version. It does not download or install anything itself. Turn this off with **Help > Check for Updates at Startup**, or check at any time with **Help > Check for Updates...**.

Installer output is written to `./dist`. Packaged builds create their default writable collection under the app's Electron `userData` directory instead of the installation folder.
