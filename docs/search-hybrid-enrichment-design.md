# Hybrid Search and Background Enrichment Design

## Goal

Improve note retrieval beyond exact text matching while keeping the app local-first, rebuildable, and safe for command-heavy and code-heavy notes.

This design treats search as a hybrid system:

- deterministic lexical retrieval for correctness and speed
- background-produced metadata for better recall
- optional semantic retrieval for long-form notes

The background thread is for precomputing metadata after saves or rebuilds. Search itself should not invoke summarization or other expensive enrichment work.

## Non-Goals

This design does not propose:

- query-time LLM calls
- replacing Markdown files as the source of truth
- making enrichment required for search correctness
- an immediate switch to SQLite
- a semantic-only search experience

Search must still work well when enrichment is missing, stale, or disabled.

## Current State

The current implementation has completed the deterministic lexical foundation described in this design.

Implemented now:

- `SearchManager.search()` operates on structured in-memory search documents instead of rereading note files at query time.
- `IndexManager` persists rebuildable `search_documents.json` and `search_postings.json` alongside the existing JSON indexes.
- notes are indexed into field-aware structures covering title, body, headings, tags, links, tasks, commands, code, and identifiers.
- multi-term queries can match across fields, including title-plus-body cases.
- note-type heuristics are in place for `operational`, `prose`, `code`, `link-task`, and `mixed`.
- exact, phrase, prefix, substring, and fuzzy matching are ranked and explained.
- typo recovery is implemented using search-postings-driven fuzzy lookup with an in-memory bucket cache keyed by token length and first character.
- result snippets are field-aware and prefer the actual matching heading, task, link, command line, or code block when possible.

Additional Phase 2 work now implemented:

- background enrichment runs through a deduping queue and manager
- enrichment is computed in a worker and applied only if freshness still matches
- `IndexManager` persists `search_enrichment.json` separately from deterministic indexes
- ranking can use `aliases`, `keywords`, and `summary` metadata without making lexical search dependent on enrichment
- search explanations and snippets can reflect enrichment-derived matches
- the global search UI now surfaces note-type badges and an `Enriched` badge when enrichment contributed

Remaining limitations:

- semantic retrieval covers stemming and synonyms only; embedding-based similarity is not implemented
- there is no matched-term highlighting in the UI yet
- concept-level recall beyond the synonym groups is still future work

## Observed Note Shapes

The stored notes are not uniform. Search quality will improve only if indexing respects the note shape.

### 1. Short operational notes

Examples:

- one or two commands to run
- a note containing a path, filename, flag, or identifier
- a brief reminder tied to an exact term

Search needs:

- exact matching
- prefix matching
- punctuation-preserving token handling
- strong support for identifiers such as `SfExport_PolicyHistory`, `--flag`, `C:\path`, `foo.bar`

### 2. Long prose or brainstorming notes

Examples:

- design notes
- planning notes
- meeting or project notes
- exploratory writing across multiple topics

Search needs:

- stemming or singular/plural normalization
- synonym-like recall
- section-aware retrieval
- semantic retrieval for concept matches when wording differs

### 3. Code or SQL notes

Examples:

- fenced code blocks
- SQL views and queries
- snippets with language-specific identifiers

Search needs:

- exact token preservation
- case-insensitive exact matching with optional raw fallback
- phrase and near-phrase matching
- field-specific handling for code blocks and command lines

### 4. Link and task-centric notes

Examples:

- short notes mostly composed of `[[Wiki Links]]`
- task lists
- notes that act as hubs

Search needs:

- indexing of link targets
- indexing of task text
- optional graph-aware ranking boosts

## Design Principles

1. Deterministic first, probabilistic second.
   Exact and lexical search must remain the foundation.

2. Search correctness must not depend on enrichment.
   A note saved one second ago should still be searchable using base indexing.

3. Preserve exactness for code-like content.
   Similarity features should help prose without degrading commands or identifiers.

4. Keep storage rebuildable from disk.
   Derived indexes and enrichment must be disposable and reconstructible.

5. Make enrichment eventually consistent.
   Save-path indexing is synchronous for core search data; enrichment arrives later.

6. Prefer low-risk integration with the current architecture.
   The current JSON-backed index and existing worker-thread pattern should be extended before adopting heavier storage.

## Proposed Search Architecture

Search should be split into layers.

```text
Query
  -> query analyzer
  -> lexical candidate generation
  -> fuzzy candidate generation
  -> optional semantic candidate generation
  -> score merge and rerank
  -> explainable results with field-aware snippets
```

Write-time processing should also be split.

```text
Save / external change / rebuild
  -> synchronous deterministic extraction and base indexing
  -> enqueue background enrichment job
  -> worker computes enrichment metadata only
  -> main process validates freshness and applies results
```

## Layer 1: Deterministic Base Index

The base index should be expanded from `titleIndex` plus `contentIndex` into a fielded search document model.

### Base per-note search document

Add a structured per-note document keyed by slug:

```json
{
  "slug": "sfexportpolicyhistory",
  "path": "data/notes/sfexportpolicyhistory.md",
  "title": "SfExport_PolicyHistory",
  "noteType": "code",
  "tags": [],
  "headings": [],
  "links": [],
  "tasks": [],
  "exactTerms": [],
  "normalizedTerms": [],
  "commandLines": [],
  "codeBlocks": [
    {
      "language": "sql",
      "terms": []
    }
  ],
  "freshness": {
    "mtimeMs": 0,
    "size": 0,
    "contentHash": "..."
  }
}
```

Recommended file:

- `data/indexes/search_documents.json`

This is the canonical search-ready representation of each note, distinct from the Markdown source and distinct from the reverse posting lists.

### Fielded posting indexes

Instead of one `contentIndex`, maintain field-aware posting maps:

- `title`
- `titleExact`
- `body`
- `heading`
- `tag`
- `link`
- `task`
- `command`
- `code`
- `identifier`

Recommended file:

- `data/indexes/search_postings.json`

Shape:

```json
{
  "title": {
    "policy": ["data/notes/sfexportpolicyhistory.md"]
  },
  "code": {
    "policyprospectguid": ["data/notes/sfexportpolicyhistory.md"]
  }
}
```

This keeps the current JSON model but allows weighted scoring by field.

### Fuzzy assist structure

The current implementation uses a lightweight in-memory typo-tolerance structure derived from `searchPostings`.

Current shape:

- a cached bucket map grouped by field
- then by token length
- then by first character, with a length-only fallback

This supports:

- minor typos
- prefix-friendly fuzzy narrowing
- bounded Levenshtein checks over a much smaller candidate set

This remains an implementation detail rather than a persisted on-disk index. If future measurement shows startup or fuzzy-query costs are too high, a persisted fuzzy structure can still be added later.

## Layer 2: Note-Type-Aware Extraction

Before enrichment, every note should be classified using deterministic heuristics. The note type guides normalization and scoring.

### Proposed note types

- `operational`
- `prose`
- `code`
- `link-task`
- `mixed`

### Suggested heuristics

`code`

- fenced code blocks exist
- high symbol density
- many SQL or programming keywords
- many identifier-shaped tokens

`operational`

- short overall length
- many command-like lines
- many paths, flags, or shell verbs

`link-task`

- many `[[links]]`
- many Markdown tasks
- relatively little prose

`prose`

- paragraphs and headings dominate
- few code markers

Else:

- `mixed`

Classification does not need to be perfect. It only needs to be good enough to avoid harmful normalization.

## Layer 3: Query Analysis

Queries should be classified before retrieval.

### Query modes

`exact-ish`

- contains punctuation such as `/`, `\`, `_`, `.`, `--`, `::`, `()`
- looks like a command, path, filename, or identifier
- quoted phrase

`natural-language`

- multiple ordinary words
- no code-like punctuation
- concept-seeking phrasing

`mixed`

- partial command plus prose
- example: `policy history sql join`

### Query normalization

For general prose terms:

- lowercase
- split camelCase and snake_case
- optionally stem body terms
- retain bigrams for phrase relevance

For exact-ish terms:

- preserve raw form
- preserve punctuation
- optionally lowercase a comparison copy
- do not stem

## Layer 4: Ranking

Search should return ranked results with an explanation of why each result matched.

### Recommended scoring signals

- title exact match
- title normalized match
- heading match
- tag match
- link-target match
- task-text match
- exact identifier match
- command-line match
- code-block match
- body lexical score
- fuzzy recovery score
- optional semantic similarity score
- optional freshness tie-breaker

### Initial weighting guidance

Use simple weighted scoring before adopting a more complex ranker.

Suggested order of importance:

1. title exact
2. identifier or command exact
3. heading and tag
4. title normalized
5. code or command lexical
6. body lexical
7. fuzzy recovery
8. semantic similarity
9. recency tie-break

Important guardrail:

Semantic similarity must not outrank a strong exact match for code-like queries.

## Layer 5: Background Enrichment

Background enrichment should improve recall and ranking, not determine whether a note is findable.

### When to enqueue jobs

- after note save
- after externally detected note change
- after full rebuild

### Worker model

Use the existing `worker_threads` pattern, but keep the worker side-effect free with respect to index persistence.

Recommended design:

1. Main process performs deterministic indexing immediately.
2. Main process enqueues an enrichment job with:
   - `relPath`
   - slug
   - freshness metadata
   - content hash
   - note type
3. Worker reads the note and computes enrichment metadata only.
4. Worker returns enrichment payload.
5. Main process validates that the note freshness is still current.
6. Main process applies the enrichment to in-memory state and persists it.

This avoids stale worker results overwriting newer index state.

### Staleness rules

Discard a worker result when:

- the note no longer exists
- the note content hash has changed since the job was queued
- a newer queued job for the same slug has already completed

### Concurrency

Start with:

- one enrichment worker
- one in-memory queue
- per-note dedupe so only the newest pending job per slug remains

This is enough for the current app scale and avoids index races.

## What Enrichment Should Produce

Enrichment output should depend on the note type.

### For prose and mixed notes

Useful outputs:

- 1 to 2 sentence summary
- generated keywords
- canonical concepts or aliases
- section summaries for long notes
- optional chunk embeddings

### For operational notes

Useful outputs:

- expanded command keywords
- extracted tools or systems
- alias hints only if deterministic extraction cannot cover them

Avoid:

- broad natural-language summaries as a primary signal

### For code or SQL notes

Useful outputs:

- language tag
- object names
- likely entities such as table names, view names, commands, flags

Avoid:

- generic summaries as a high-weight ranking input

### For link-task notes

Useful outputs:

- hub-note classification
- extracted task themes
- link target aliases

### Enrichment storage

Recommended file:

- `data/indexes/search_enrichment.json`

Example:

```json
{
  "text-chef": {
    "summary": "Template-driven text transformation utility with per-line and once blocks.",
    "keywords": ["parser", "template", "input", "separator", "terminator"],
    "aliases": ["text transformation", "templating tool"],
    "contentHash": "..."
  }
}
```

## Optional Semantic Retrieval

Semantic retrieval is useful mainly for longer prose notes where wording varies.

It is not the right primary tool for:

- short operational notes
- identifier lookups
- code or SQL fragments

### Recommended semantic unit

Embed chunks, not whole notes.

Chunk by:

- heading section
- paragraph group
- capped line or token window

Recommended file:

- `data/indexes/search_chunks.json`

Example:

```json
[
  {
    "slug": "text-chef",
    "path": "data/notes/text-chef.md",
    "chunkId": "text-chef#purpose",
    "heading": "Purpose",
    "text": "Text Chef is intended to be a lightweight alternative...",
    "embedding": []
  }
]
```

### Semantic gating

Run semantic retrieval only when:

- the query is natural-language or mixed
- semantic features are enabled
- the collection has enrichment coverage for enough notes

Do not run semantic retrieval for obviously exact-ish queries unless explicitly requested by the user.

## Snippets and Result Explanations

Results should explain why they matched.

Each result should report:

- top matching field
- matched terms
- note type
- whether enrichment contributed

Examples:

- `Title match`
- `Command phrase match`
- `Prefix task match`
- `Fuzzy identifier match`
- `Semantic section match`

Snippet generation should prefer the best matching field:

- heading context for heading matches
- command line for command matches
- code fence excerpt for code matches
- summarized sentence or matched paragraph for prose matches

This is better than a generic first-match body excerpt and is now the implemented behavior for deterministic search.

## Eventual Consistency Model

The system should explicitly accept that enrichment can lag behind saves.

Rules:

- synchronous save updates deterministic indexes immediately
- search remains usable without enrichment
- enrichment is best-effort and freshness-gated
- stale enrichment is silently discarded

This fits the product behavior well:

- recently edited notes are already prominent in the UI
- a user rarely needs concept-expanded search for the note they just saved

## Suggested Index File Layout

This design keeps the current rebuildable JSON direction and adds search-specific files.

```text
data/indexes/
  title_index.json
  content_index.json
  note_tokens.json
  note_freshness.json
  search_documents.json
  search_postings.json
  search_enrichment.json
  search_chunks.json
```

The current implementation uses the first seven files above. `search_chunks.json` remains a future phase.

## Save and Rebuild Flow

### Save path

1. Save note contents.
2. Recompute deterministic search document.
3. Update fielded postings.
4. Update freshness metadata.
5. Persist base search indexes.
6. Enqueue enrichment job.

### Rebuild path

1. Scan all notes.
2. Rebuild deterministic search documents and postings from disk.
3. Persist base search indexes.
4. Enqueue backfill enrichment jobs.
5. Apply enrichment results as they complete.

This ensures rebuild remains deterministic while enrichment remains optional.

## Storage Recommendation

Stay JSON-backed for the first implementation of improved search.

Reasons:

- it matches the current architecture
- it keeps rebuild behavior straightforward
- it avoids introducing migration and packaging complexity while the search model is still changing

However, this design should be implemented behind an index abstraction so that Phase 3 or later can move the search store to SQLite or SQLite FTS if measurement justifies it.

## Testing Strategy

Add tests in three groups.

### 1. Deterministic indexing and retrieval

- mixed-field queries match when terms are split across title and body
- command-like queries preserve punctuation-sensitive recall
- title, heading, tag, task, and link fields are indexed independently
- fuzzy matching recovers minor typos without dominating exact matches

### 2. Background enrichment behavior

- save immediately updates base search state
- stale worker results are discarded when a second save occurs
- only the newest queued job per slug is applied
- search still returns useful results with enrichment disabled

### 3. Note-shape-specific relevance

- code notes rank exact identifier matches highest
- operational notes rank command and path matches above prose notes
- prose notes can match conceptually related queries through enrichment
- link-task notes surface on linked-note and task-text queries

## Phased Delivery

### Phase 1: Better Lexical Search

Completed:

- introduced fielded search documents
- added field-aware posting indexes
- fixed mixed-field matching
- added note classification
- added exact-ish query handling
- added ranking, explanations, and field-aware snippets
- added typo recovery using postings-driven fuzzy lookup

Remaining polish:

- matched-term highlighting in the UI
- optional additional ranking refinement if manual spot checks expose weak cases

### Phase 2: Background Enrichment

Implemented:

- enrichment queue orchestration and worker-backed execution
- freshness-gated apply logic with stale-job rejection
- persisted summaries, keywords, aliases, and content-hash tracking in `search_enrichment.json`
- enrichment-aware ranking, explanations, and snippets
- UI badges for note type and enrichment contribution in the global search modal

Remaining polish:

- stronger UI affordances for enrichment-specific match sources if users need more explicit distinction between `alias`, `keyword`, and `summary`
- doc refresh and broader manual relevance review before Phase 2 is considered fully closed

### Phase 3: Semantic Retrieval

- chunk long notes
- add optional embeddings
- merge semantic candidates into ranking for prose-focused queries
- measure quality and latency impact

### Phase 4: Storage Abstraction and Measurement

- define a search index storage interface
- benchmark JSON vs SQLite-backed storage
- adopt SQLite only if startup, update, or query cost justifies it

## Recommendation

The deterministic lexical layer is now in place, so the best next step is no longer base retrieval work.

The best next step is:

1. add background enrichment as optional metadata
2. keep enrichment freshness-gated and eventually consistent
3. add semantic retrieval only for long-form note chunks
4. optionally improve UI affordances such as matched-term highlighting

This fits the current Electron and JSON-backed architecture, preserves exact behavior for commands and code, and improves recall for brainstorming-style notes without making search dependent on background jobs.
