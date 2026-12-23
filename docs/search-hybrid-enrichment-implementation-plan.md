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

- do not block Phase 1 on enrichment
- keep base search behavior rebuildable from Markdown files
- prefer additive indexes over destructive migration
- keep new behavior behind internal feature flags until tests pass
- extend existing test suites where practical and add focused new suites for new search components

## Status Summary

Current status:

- Phase 1 is substantially complete and committed.
- Phase 2 core enrichment infrastructure is implemented and under test.
- deterministic search documents and fielded postings are persisted and rebuilt from disk
- search no longer rereads note files at query time
- note classification, query analysis, ranking, explanations, and field-aware snippets are implemented
- typo recovery is implemented and optimized with a postings-derived fuzzy bucket cache
- background enrichment queueing, worker execution, freshness-gated apply, and persisted enrichment storage are implemented
- search can use enrichment as a secondary ranking signal and the UI now surfaces note-type and enrichment badges

Remaining active work:

- small Phase 1 polish such as matched-term highlighting in the UI
- Phase 2 polish and relevance review
- Phase 4 storage abstraction and measurement

## Phase 1: Deterministic Search Foundation

## Objective

Replace the current boolean substring search with a ranked, field-aware lexical search that still works entirely from deterministic data.

## Status

Completed, with only minor UI polish remaining.

## Delivered

- added per-note search documents
- added fielded posting indexes
- added query classification for exact-ish vs natural-language queries
- added ranked results and field-aware explanations
- kept search fully functional with no enrichment data present
- added typo recovery with postings-driven fuzzy candidate generation
- added field-aware snippets that prefer the actual matching line or block

## Code Areas

Primary files to change:

- `src/indexManager.js`
- `src/searchManager.js`
- `src/notesService.js`

Implemented new modules:

- `src/searchDocumentBuilder.js`
- `src/searchQueryAnalyzer.js`
- `src/searchRanker.js`

Updated UI-touching files:

- `renderer/renderer.js`
- `renderer/index.html`

## Completed Work

1. Added a structured search document per note.
   This includes title, slug, path, headings, tags, links, tasks, note type, exact terms, normalized terms, command lines, and code-block metadata.

2. Added fielded postings.
   Search now indexes `title`, `body`, `heading`, `tag`, `link`, `task`, `command`, `code`, and `identifier`.

3. Refactored tokenization.
   The implementation keeps a normalized prose path and an exact token path so punctuation-sensitive queries still work.

4. Added note-type heuristics.
   The implementation supports `operational`, `prose`, `code`, `link-task`, and `mixed`.

5. Added query analysis.
   Exact-ish queries are detected and not over-normalized.

6. Added ranking.
   Results are ordered by weighted match quality rather than only matched/not matched.

7. Added match explanations and better snippets.
   Snippets now come from the strongest matching field and prefer the actual matched heading, task, link, command line, or code block where possible.

8. Preserved the current API shape where practical.
   The search response still returns `titleMatches`, `contentMatches`, and `results`.

9. Added typo recovery optimization.
   Fuzzy lookup now uses a postings-derived in-memory bucket cache keyed by token length and first character, with version-based invalidation.

## Remaining Phase 1 Work

- add matched-term highlighting in the search UI
- optionally add a dedicated `__tests__/searchRanker.test.js` suite if ranking logic keeps growing
- do one broader manual relevance pass over real notes before declaring Phase 1 fully closed

## Acceptance Criteria

- queries can match across title and body together
- exact-ish queries preserve strong identifier and command recall
- heading, task, and link matches participate in search
- search no longer rereads all notes on every query
- result ordering is stable and explainable
- search works with no enrichment files present
- fuzzy lookup avoids full posting scans in the common case

## Test Coverage

Implemented test coverage:

- `__tests__/indexManager.test.js`
- `__tests__/notesService.test.js`
- `__tests__/searchManager.test.js`
- `__tests__/searchQueryAnalyzer.test.js`
- `__tests__/searchDocumentBuilder.test.js`

Covered behaviors:

- mixed-field query matches when one term is in title and another is in body
- title exact outranks body-only match
- command-like query preserves punctuation-sensitive recall
- code identifier query outranks prose partial match
- headings are indexed and surfaced
- tasks are indexed and surfaced
- `[[links]]` are indexed and surfaced
- typo recovery does not outrank strong exact matches
- empty enrichment state does not break search
- fuzzy cache invalidates after postings change
- field-aware snippets use the actual matching command or task line

## Phase 2: Background Enrichment Queue

## Status

Substantially complete, with follow-up polish remaining.

## Objective

Add eventual-consistency enrichment after save and rebuild without letting worker results overwrite newer search state.

## Scope

- add enrichment queue orchestration
- add worker for side-effect-free enrichment computation
- add freshness-gated apply logic
- persist enrichment metadata separately from deterministic indexes
- keep search functional if the worker never runs
- surface enrichment contribution in search results and the UI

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

## Completed Work

1. Added enrichment storage.
   `search_enrichment.json` now persists `summary`, `keywords`, `aliases`, `contentHash`, and related metadata separately from deterministic indexes.

2. Added queue orchestration in the service layer.
   Jobs are enqueued after save and rebuild flows, with per-note dedupe.

3. Kept worker output pure.
   The worker computes enrichment only; apply and persistence happen in the main process or service layer.

4. Added freshness validation before apply.
   Stale jobs are dropped when the note no longer exists or the content hash has changed.

5. Added note-type-aware enrichment behavior.
   Code-heavy notes avoid broad summaries while prose and mixed notes can receive summaries, aliases, and keywords.

6. Integrated enrichment into ranking and explanations.
   Search can use aliases, keywords, and summary text as a secondary signal, and explanations/snippets now reflect that.

7. Surfaced enrichment metadata in the UI.
   Global search now renders note-type badges and an `Enriched` badge when enrichment contributed to the result.

## Remaining Phase 2 Work

- decide whether the UI should distinguish `Alias`, `Keyword`, and `Summary` contributions more explicitly than the current `Enriched` badge
- do a broader manual relevance pass over real notes now that enrichment can influence results
- refresh documentation and acceptance criteria once manual spot checks are complete

## Acceptance Criteria

- save path updates deterministic search immediately
- search still works before enrichment completes
- stale worker results are discarded
- only newest pending enrichment per note is applied
- enrichment data persists separately and can be rebuilt or deleted without breaking search

## Test Coverage

Implemented and extended suites:

- `__tests__/notesService.test.js`
- `__tests__/searchEnrichmentQueue.test.js`
- `__tests__/searchEnrichmentManager.test.js`
- `__tests__/searchManager.test.js`
- `e2e/autosave.spec.js`

Covered behaviors:

- save immediately updates deterministic search state
- immediate search after save works before enrichment applies
- stale enrichment result is dropped after a second save
- deduped queue keeps only the latest job for a note
- worker failure does not break note save or search
- enrichment disabled mode still returns stable results
- code-heavy notes skip broad summary generation
- enrichment-derived matches are surfaced in search results
- global search renders note-type badges in the live Electron UI

## Phase 3: Optional Semantic Retrieval

## Status

Implemented with stem and synonym matching. Embedding-based similarity was dropped.

## Objective

Improve recall for long-form prose notes by indexing chunks for semantic retrieval while keeping exact and lexical ranking dominant for code-like queries.

## Scope

- chunk long notes
- store chunk metadata
- match chunks by stem and synonym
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

## Status

Not started.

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
node .\node_modules\jest\bin\jest.js __tests__/searchQueryAnalyzer.test.js __tests__/searchDocumentBuilder.test.js --runInBand
```

As new suites are added, expand the targeted runs before using the full test suite.

## Recommended Build Order

Use this order for the remaining work unless implementation details prove a dependency mismatch:

1. matched-term highlighting polish
2. enrichment queue and worker abstraction
3. enrichment apply logic and tests
4. chunking and semantic retrieval
5. storage abstraction and benchmarking

## Recommendation

Phase 1 has already delivered the largest deterministic search improvements and its core test coverage is in place.

The next meaningful implementation step is Phase 2, because the remaining deterministic work is mostly polish:

- add enrichment queue orchestration
- keep save-path indexing authoritative
- apply freshness-gated enrichment as optional metadata
