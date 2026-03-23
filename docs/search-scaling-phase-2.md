# Search Scaling Phase 2

## Goal

Reduce unnecessary reprocessing from file watcher activity and make index freshness explicit per note.

## Scope

- Add per-note file freshness metadata.
- Gate external reprocessing on cheap file-change signals.
- Optionally add content hashing after a coarse timestamp/size check.

## Tasks

- [ ] Add per-note metadata for `mtimeMs` and file size.
- [ ] Update external-change handling to compare stored metadata before reparsing.
- [ ] Add optional content hashing for deduping harmless rewrites.
- [ ] Add tests for watcher-driven add/change/unlink flows.
- [ ] Add benchmarks for repeated external writes with unchanged contents.

## Success Criteria

- External file events do not trigger full reparsing when `mtimeMs` and size are unchanged.
- Harmless rewrites can be skipped when hashing is enabled.
- Search indexes remain correct after real external changes.

## Notes

- Watcher events remain the primary trigger.
- File metadata is a filter layer, not a replacement for event-driven sync.
