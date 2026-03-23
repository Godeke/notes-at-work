# Search Scaling Phase 3

## Goal

Decide whether the JSON-backed index should stay in place or move behind a SQLite-backed abstraction.

## Scope

- Introduce an index storage abstraction.
- Evaluate plain SQLite tables first.
- Consider SQLite FTS only if search semantics or collection size justify it.

## Tasks

- [ ] Define an index storage interface independent of `NotesService`.
- [ ] Add benchmark fixtures for large collections.
- [ ] Compare JSON persistence vs SQLite for startup, update, save, and search.
- [ ] If needed, implement a SQLite-backed index store for notes, tokens, links, tasks, and freshness metadata.
- [ ] If needed, evaluate SQLite FTS for ranked search or phrase search.

## Success Criteria

- Storage choice is based on measured startup/update/query costs.
- `NotesService` does not depend directly on JSON file layout.
- Migration path is documented if SQLite is adopted.

## Notes

- SQLite is a reasonable target here, but only after the current per-note indexing model is cleaned up.
