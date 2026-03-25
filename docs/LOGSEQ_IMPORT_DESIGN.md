# Logseq Note Import Design

## Goal

Import Logseq page notes into the existing Notes at Work collection format so they become normal app-managed notes and are included in search indexing.

This design is intentionally narrow. It does not cover:

- opening a Logseq graph in place
- journal import
- whiteboard import
- Logseq config or theme import
- full Logseq feature parity

The outcome for v1 is simple:

- select a Logseq graph
- import notes from `pages/`
- optionally copy referenced assets needed by those notes
- write imported notes into `data/notes`
- rebuild indexes so the imported notes are searchable

## Source Shape

The sampled Logseq graph at `E:\Dropbox\Logseq\Logseq` contains:

- `pages/`
- `journals/`
- `assets/`
- `whiteboards/`
- `logseq/`

For this feature, only `pages/` is in scope as a source of notes.

Observed characteristics of `pages/*.md`:

- bullet-oriented Markdown content
- wiki links like `[[Page Name]]`
- image references like `../assets/image_1755209926238_0.png`
- occasional Logseq image size annotations like `{:height 671, :width 621}`
- property lines such as `id:: ...`
- at least some embedded base64 image content

## Product Decision

Support import only.

The app will not treat a Logseq graph as a first-class collection format. Instead, it will:

1. scan a Logseq source folder
2. read `pages/*.md`
3. transform only what is necessary
4. write the results into the app's native collection layout
5. rebuild indexes

This keeps the runtime architecture simpler and avoids spreading Logseq-specific behavior through the rest of the app.

## Import Scope

Included in v1:

- import Markdown files from `pages/`
- preserve readable Markdown body
- preserve `[[Wiki Links]]`
- import enough linked assets for imported notes to render correctly
- index imported notes with the existing search pipeline

Explicitly out of scope:

- `journals/`
- `whiteboards/`
- `logseq/.recycle/`
- `logseq/config.edn`
- page properties as structured metadata
- macros, queries, and other advanced Logseq constructs beyond preserving them as plain text

## Current Gaps

The current app can manage native collections and index Markdown notes, but it does not yet provide:

- a Logseq import workflow
- source validation for Logseq graphs
- a scanner that reads `pages/` from an external source tree
- asset-copy and link-rewrite logic for Logseq note content
- import reporting for skipped or partially converted content

The indexing model itself is already close to what we need because imported notes will end up as ordinary native notes.

## Import Flow

Add a dedicated action:

- `File -> Import Logseq Notes...`

Suggested user flow:

1. User selects a Logseq root folder.
2. App validates that `pages/` exists.
3. App scans `pages/` and shows a summary:
   - note count
   - referenced asset count
   - notes with warnings
4. User selects the destination collection, or defaults to the current collection.
5. App imports notes into native storage.
6. App copies referenced assets when needed.
7. App rebuilds indexes.
8. App displays an import summary and stores an import report.

## Validation Rules

For this feature, a source folder is valid when:

- `pages/` exists and is a directory

Optional folders:

- `assets/`
- `journals/`
- `whiteboards/`
- `logseq/`

Warnings, not hard failures:

- missing `assets/` when notes reference `../assets/...`
- unsupported Logseq syntax in note bodies
- duplicate destination slugs

Example validation result:

```js
{
  valid: true,
  format: "logseq-import-source",
  noteRoot: "pages",
  hasAssets: true,
  message: "Valid Logseq import source with page notes"
}
```

## Destination Mapping

Imported content should land in the native collection structure:

```text
data/
  notes/
  attachments/
  indexes/
imports/
  logseq-import-report.json
```

Mapping rules:

- `pages/Foo.md` -> new native note under `data/notes`
- referenced `assets/...` -> copied into `data/attachments/logseq/...`
- journals, whiteboards, and recycle files are ignored

The imported notes should behave exactly like notes created inside the app after import.

## Note Conversion Rules

Keep conversion conservative.

Rules:

- preserve the Markdown body as much as possible
- preserve bullet indentation and checklists
- preserve `[[Page Name]]` links
- preserve ordinary Markdown links
- preserve property lines like `id:: ...` as visible text
- leave unsupported Logseq syntax in place unless it breaks import

Title rules:

- default title = filename without extension
- URL-decode filenames before deriving the title
- generate destination slugs with the existing slug logic
- resolve collisions with the existing unique-slug behavior

## Asset Handling

Asset import is only needed insofar as imported notes reference those assets.

Supported source forms:

- `![image.png](../assets/foo.png)`
- `![](../assets/foo.png)`
- remote URLs
- `data:image/...` URIs

Rules:

- if an imported note references `../assets/...` and the file exists, copy it into `data/attachments/logseq/...`
- rewrite the imported note to point at the copied native attachment path
- leave remote URLs unchanged
- for `data:image/...` content, keep it inline in v1 and record a warning in the import report

Logseq size annotations such as `{:height 671, :width 621}` should be stripped during import rewrite when attached to image lines, since they are not meaningful in the native note format.

## Search and Indexing

No Logseq-specific search model is required.

After import:

- imported notes exist as ordinary native Markdown files
- `IndexManager.rebuildIndexes()` runs against the destination collection
- imported notes are included in title and content indexes
- `[[Wiki Links]]` participate in the existing link graph behavior

This design deliberately avoids multi-root indexing or any runtime support for `pages/` as a live external note root.

## Import Report

Write an import report to the destination collection:

- `imports/logseq-import-report.json`

Recommended schema:

```json
{
  "source": "E:\\Dropbox\\Logseq\\Logseq",
  "importedAt": "2026-03-24T00:00:00.000Z",
  "notesImported": 0,
  "assetsCopied": 0,
  "notesSkipped": [],
  "notesWithWarnings": [],
  "warnings": []
}
```

Warnings should include:

- unresolved asset links
- inline base64 images left unchanged
- duplicate title or slug collisions
- unsupported Logseq constructs detected during import

## Implementation Areas

Expected code changes:

- `main.js`
  - add the import menu action and IPC wiring
- `preload.js`
  - expose import APIs to the renderer if progress UI is needed
- `src/configManager.js`
  - add source validation helper for Logseq import
- `src/notesService.js`
  - add an import entry point that writes native notes and triggers reindexing
- import-specific helper module
  - scan `pages/`
  - parse referenced assets
  - rewrite note content
  - emit import report

The rest of the app should remain native-collection oriented.

## Testing Strategy

Add fixture coverage for:

- validation of a Logseq import source with `pages/`
- import of plain page notes
- preservation of `[[Wiki Links]]`
- rewrite of `../assets/...` references
- stripping of Logseq image size annotations
- indexing of imported notes after rebuild
- duplicate-title handling
- skipped non-page content

Minimum fixture set:

- one simple page note
- one page note linking to another page
- one page note referencing an asset
- one page note containing a property line like `id:: ...`
- one ignored journal file
- one ignored whiteboard file

## Risks

- filename-derived titles may collide after decoding or slug normalization
- some Logseq syntax may render imperfectly after import even if the raw Markdown is preserved
- large inline base64 images may leave oversized note files
- asset references may be incomplete if a note points to missing files

## Phased Delivery

### Phase 1

- validate Logseq source folders by presence of `pages/`
- implement page-note scanner
- import page notes into native notes directory
- rebuild indexes

### Phase 2

- copy referenced assets
- rewrite note content to native attachment paths
- generate import report

### Phase 3

- improve warning detection for unsupported Logseq constructs
- optionally extract inline base64 images to native attachments

## Recommendation

Keep this as a one-way import pipeline. The app already knows how to manage and index native Markdown notes; the most pragmatic approach is to convert Logseq page notes into that format at import time and avoid introducing Logseq-aware runtime collection behavior.
