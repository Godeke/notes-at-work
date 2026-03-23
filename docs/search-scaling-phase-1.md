# Search Scaling Phase 1

## Goal

Remove the highest-cost global work from the current JSON-backed index implementation while keeping the existing storage model and behavior intact.

## Scope

- Add persisted per-note token metadata.
- Update note indexing to diff old tokens vs new tokens.
- Use note-local token removal on delete/external unlink.
- Keep current JSON index files and current search semantics.

## Tasks

- [x] Add `note_tokens.json` persistence to `IndexManager`.
- [x] Populate per-note token lists during full rebuild.
- [x] Update `addToIndex()` to record the token set for each note.
- [x] Refactor `updateNoteTokensAndLinks()` to remove only tokens previously contributed by the edited note.
- [x] Refactor `removeFromIndex()` to remove only tokens previously contributed by the deleted note.
- [x] Preserve existing backlinks/tasks behavior.
- [x] Add tests covering per-note token metadata and incremental token removal.
- [x] Run the affected service/index tests.

## Success Criteria

- Editing one note does not scan every token bucket in `contentIndex`.
- Deleting one note does not scan every token bucket in `contentIndex` when note token metadata exists.
- Existing note create/update/delete/search tests still pass.
- Index files remain readable across startup and rebuild.

## Notes

- This phase is intentionally storage-conservative.
- If performance is already acceptable after this phase, Phase 2 can remain lightweight.
