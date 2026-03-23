# Search Scaling Phase 2

## Goal

Reduce unnecessary reprocessing from file watcher activity and make index freshness explicit per note.

## Scope

- Add per-note file freshness metadata.
- Gate external reprocessing on cheap file-change signals.
- Optionally add content hashing after a coarse timestamp/size check.

## Tasks

- [x] Add per-note metadata for `mtimeMs` and file size.
- [x] Update external-change handling to compare stored metadata before reparsing.
- [x] Add optional content hashing for deduping harmless rewrites.
- [x] Add tests for watcher-driven add/change/unlink flows.
- [x] Add benchmarks for repeated external writes with unchanged contents.

## Success Criteria

- External file events do not trigger full reparsing when `mtimeMs` and size are unchanged.
- Harmless rewrites can be skipped when hashing is enabled.
- Search indexes remain correct after real external changes.

## Implemented

- Persisted per-note freshness metadata in `note_freshness.json`.
- Kept freshness metadata current on create, update, rename, rebuild, delete, and task-toggle flows.
- Added a coarse external-change gate using stored `mtimeMs` and file size before reparsing.
- Added optional content-hash deduping behind `enable_content_hashing`.
- Updated watcher plumbing so file `add` events are forwarded as `add` instead of being collapsed into `change`.

## Files Changed

- `src/indexManager.js`
  Stores and persists note freshness metadata and hash helpers.
- `src/notesService.js`
  Applies coarse freshness gating and optional hash-based skip logic for external file events.
- `main.js`
  Preserves the real watcher event type for `add` vs `change`.
- `__tests__/notesService.test.js`
  Covers external add/change/unlink flows, unchanged-event skips, and hash-gated harmless rewrites.
- `scripts/benchmarks/external-write-benchmark.js`
  Benchmarks repeated unchanged watcher events and harmless rewrites.
- `package.json`
  Adds `benchmark:external-writes`.

## Verification

- `node .\node_modules\jest\bin\jest.js __tests__/notesService.test.js --runInBand`
  Passed after the phase 2 changes.
- `node scripts/benchmarks/external-write-benchmark.js`
  Ran successfully and exercised both the metadata gate and the hash gate.

## Notes

- Watcher events remain the primary trigger.
- File metadata is a filter layer, not a replacement for event-driven sync.
- The hash path compares parsed title/body content, so harmless frontmatter timestamp rewrites can be skipped while title/body changes still reindex.
