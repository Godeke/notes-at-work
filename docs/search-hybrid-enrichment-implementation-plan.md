# Hybrid Search and Background Enrichment Implementation Plan

## Goal

Turn the hybrid search design into an incremental implementation plan that:

- improves search quality without destabilizing current note operations
- keeps deterministic search usable immediately after save
- adds background enrichment only as optional metadata
- requires test coverage for each phase before rollout

This plan assumes the design in `docs/search-hybrid-enrichment-design.md` remains the architecture source of truth.

## Delivery Strategy

Implement this in phases, with each phase preserving a working and testable search system.

Rules for execution:

- do not block Phase 1 on enrichment or embeddings
- keep base search behavior rebuildable from Markdown files
- prefer additive indexes over destructive migration
- keep new behavior behind internal feature flags until tests pass
- extend existing test suites where practical and add focused new suites for new search components

## Phase 1: Deterministic Search Foundation

## Objective

Replace the current boolean substring search with a ranked, field-aware lexical search that still works entirely from deterministic data.

## Scope

- add per-note search documents
- add fielded posting indexes
- add query classification for exact-ish vs natural-language queries
- add ranked results and field-aware explanations
- keep search fully functional with no enrichment data present

## Code Areas

Primary files to change:

- `src/indexManager.js`
- `src/searchManager.js`
- `src/notesService.js`

Recommended new modules:

- `src/searchDocumentBuilder.js`
- `src/searchQueryAnalyzer.js`
- `src/searchRanker.js`

Optional UI-touching files if result explanations are surfaced:

- `renderer/renderer.js`
- `preload.js`
- `main.js`

## Implementation Tasks

1. Add a structured search document per note.
   Include title, slug, path, headings, tags, links, tasks, note type, exact terms, normalized terms, command lines, and code-block metadata.

2. Add fielded postings.
   Replace single-field lookup assumptions with indexed fields such as `title`, `body`, `heading`, `tag`, `link`, `task`, `command`, `code`, and `identifier`.

3. Refactor tokenization.
   Keep a normalized prose path and an exact token path so punctuation-sensitive queries still work.

4. Add note-type heuristics.
   Support at least `operational`, `prose`, `code`, `link-task`, and `mixed`.

5. Add query analysis.
   Detect exact-ish queries and avoid over-normalizing them.

6. Add ranking.
   Return results ordered by weighted match quality rather than only matched/not matched.

7. Add match explanations and better snippets.
   Snippets should come from the strongest matching field, not only the first body occurrence.

8. Preserve current API shape where possible.
   Continue returning `titleMatches`, `contentMatches`, and `results`, even if internals become richer.

## Acceptance Criteria

- queries can match across title and body together
- exact-ish queries preserve strong identifier and command recall
- heading, task, and link matches participate in search
- search no longer rereads all notes on every query
- result ordering is stable and explainable
- search works with no enrichment files present

## Test Coverage

Extend existing tests:

- `__tests__/indexManager.test.js`
- `__tests__/notesService.test.js`

Add new test suites:

- `__tests__/searchManager.test.js`
- `__tests__/searchQueryAnalyzer.test.js`
- `__tests__/searchRanker.test.js`
- `__tests__/searchDocumentBuilder.test.js`

Required tests:

- mixed-field query matches when one term is in title and another is in body
- title exact outranks body-only match
- command-like query preserves punctuation-sensitive recall
- code identifier query outranks prose partial match
- headings are indexed and surfaced
- tasks are indexed and surfaced
- `[[links]]` are indexed and surfaced
- typo recovery does not outrank strong exact matches
- empty enrichment state does not break search

## Phase 2: Background Enrichment Queue

## Objective

Add eventual-consistency enrichment after save and rebuild without letting worker results overwrite newer search state.

## Scope

- add enrichment queue orchestration
- add worker for side-effect-free enrichment computation
- add freshness-gated apply logic
- persist enrichment metadata separately from deterministic indexes
- keep search functional if the worker never runs

## Code Areas

Primary files to change:

- `main.js`
- `src/indexManager.js`
- `src/notesService.js`

Recommended new modules:

- `src/searchEnrichmentQueue.js`
- `src/searchEnrichmentManager.js`
- `src/workers/searchEnrichmentWorker.js`

Optional IPC updates:

- `preload.js`
- `renderer/renderer.js`

## Implementation Tasks

1. Add enrichment storage.
   Persist `summary`, `keywords`, `aliases`, `contentHash`, and enrichment timestamps in a separate index file.

2. Add queue orchestration in the main process or service layer.
   Queue jobs after save, external change, and rebuild.

3. Keep worker output pure.
   Worker should compute metadata and return it. The main process should own the final apply step.

4. Validate freshness before apply.
   Reject stale jobs when the note hash or freshness no longer matches.

5. Add per-note dedupe.
   Only the newest pending job per note should remain relevant.

6. Gate enrichment by note type.
   Skip or limit broad summarization for short operational notes and code-heavy notes.

7. Keep search explanations enrichment-aware.
   When enrichment contributes, results should say so.

## Acceptance Criteria

- save path updates deterministic search immediately
- search still works before enrichment completes
- stale worker results are discarded
- only newest pending enrichment per note is applied
- enrichment data persists separately and can be rebuilt or deleted without breaking search

## Test Coverage

Extend existing tests:

- `__tests__/notesService.test.js`

Add new test suites:

- `__tests__/searchEnrichmentQueue.test.js`
- `__tests__/searchEnrichmentManager.test.js`

Recommended approach:

- unit-test queue logic with an injected fake worker runner
- avoid flaky worker-thread tests by abstracting worker launch behind a small interface
- keep one integration test using the real worker path once queue logic is already covered

Required tests:

- save immediately updates deterministic search state
- immediate search after save works before enrichment applies
- stale enrichment result is dropped after a second save
- deduped queue keeps only latest job for a note
- worker failure does not break note save or search
- enrichment disabled mode still returns stable results
- code-heavy notes skip broad summary generation

## Phase 3: Optional Semantic Retrieval

## Objective

Improve recall for long-form prose notes by indexing chunks for semantic retrieval while keeping exact and lexical ranking dominant for code-like queries.

## Scope

- chunk long notes
- store chunk metadata
- optionally attach embeddings
- merge semantic candidates into the existing ranker
- gate semantic retrieval by query mode

## Code Areas

Primary files to change:

- `src/searchManager.js`
- `src/searchRanker.js`
- `src/indexManager.js`

Recommended new modules:

- `src/searchChunkBuilder.js`
- `src/searchSemanticRetriever.js`

Potential new worker responsibilities:

- extend `src/workers/searchEnrichmentWorker.js`

## Implementation Tasks

1. Chunk long notes by heading or paragraph group.

2. Persist chunk metadata separately from note-level documents.

3. Add a semantic candidate retrieval layer.
   Keep it optional and query-mode-aware.

4. Merge semantic scores carefully.
   Semantic matches should help prose retrieval but should not outrank strong exact lexical hits.

5. Add fallback behavior.
   If semantic infrastructure is absent, lexical search must continue normally.

## Acceptance Criteria

- long prose notes can surface on conceptually related queries
- semantic retrieval is skipped for exact-ish queries by default
- exact title, command, and identifier matches remain top-ranked where expected
- semantic data can be absent without breaking search

## Test Coverage

Add new test suites:

- `__tests__/searchChunkBuilder.test.js`
- `__tests__/searchSemanticRetriever.test.js`
- `__tests__/searchHybridRanking.test.js`

Required tests:

- long note is chunked deterministically
- semantic candidate merge improves recall for prose-like queries
- exact identifier queries still rank exact lexical matches first
- semantic retrieval is bypassed for command-style queries
- semantic absence falls back cleanly to lexical search

## Phase 4: Storage Abstraction and Measurement

## Objective

Prepare for an optional move away from raw JSON index files only after behavior is stable and measurement says the move is worth it.

## Scope

- isolate index storage behind an interface
- keep current JSON implementation as one backend
- benchmark startup, update, rebuild, and search
- evaluate SQLite or SQLite FTS only if needed

## Code Areas

Primary files to change:

- `src/indexManager.js`
- `src/searchManager.js`

Recommended new modules:

- `src/searchIndexStore.js`
- `src/searchIndexStoreJson.js`
- optional later: `src/searchIndexStoreSqlite.js`

## Implementation Tasks

1. Introduce a storage abstraction for search documents, postings, ngrams, enrichment, and chunks.

2. Move JSON read/write behavior behind the abstraction.

3. Add benchmark fixtures large enough to expose startup and query costs.

4. Compare current JSON behavior to a SQLite-backed prototype only after Phases 1 through 3 are test-stable.

## Acceptance Criteria

- search code no longer depends directly on file layout details
- JSON remains a supported backend
- storage choice is evidence-based rather than assumed

## Test Coverage

Add new test suites:

- `__tests__/searchIndexStore.test.js`

Add or extend benchmark scripts:

- `scripts/benchmarks/external-write-benchmark.js`
- new: `scripts/benchmarks/search-benchmark.js`

Required tests:

- JSON-backed storage passes the same contract tests as the abstract store
- switching backend does not change search result correctness for the shared fixture set

## Cross-Cutting Test Fixture Plan

Use a shared fixture set that covers the real note shapes this app stores.

Minimum fixture categories:

- short command note with flags and paths
- SQL-heavy note with identifiers and code fences
- prose brainstorming note with headings and varied terminology
- link hub note with multiple `[[links]]`
- task list note
- mixed note with title/body split terms

Recommended fixture location:

- `__tests__/fixtures/search/`

Recommended helper:

- a fixture loader that creates notes through `NotesService` where possible so indexes are exercised realistically

## Rollout and Gating

Feature gating should be explicit.

Suggested internal flags:

- `enable_fielded_search`
- `enable_search_enrichment`
- `enable_search_semantics`

Rollout policy:

- Phase 1 flag can become default once deterministic search tests pass
- Phase 2 stays gated until stale-job and failure-mode tests pass
- Phase 3 stays gated until hybrid ranking tests pass and relevance is manually spot-checked

## Suggested Verification Commands

During implementation, keep a small, focused verification loop.

Recommended commands:

```powershell
node .\node_modules\jest\bin\jest.js __tests__/indexManager.test.js --runInBand
node .\node_modules\jest\bin\jest.js __tests__/notesService.test.js --runInBand
node .\node_modules\jest\bin\jest.js __tests__/searchManager.test.js --runInBand
```

As new suites are added, expand the targeted runs before using the full test suite.

## Recommended Build Order

Use this order unless implementation details prove a dependency mismatch:

1. `searchDocumentBuilder`
2. fielded index persistence in `IndexManager`
3. `searchQueryAnalyzer`
4. `searchRanker`
5. `SearchManager` refactor to use the new index structures
6. tests for deterministic retrieval
7. enrichment queue and worker abstraction
8. enrichment apply logic and tests
9. chunking and semantic retrieval
10. storage abstraction and benchmarking

## Recommendation

Start by delivering Phase 1 completely, including tests, before writing any enrichment worker code.

That phase will already fix the largest current search weaknesses:

- title/body split misses
- poor exact handling for identifiers and commands
- lack of ranking
- lack of field-aware retrieval

Once Phase 1 is stable and covered, Phase 2 can safely add background enrichment without making search correctness depend on it.
