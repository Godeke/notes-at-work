# Search In-Memory Optimization Plan

## Goal

Keep JSON persistence for now, but reduce query-time cost by tightening the in-memory search path.

The current benchmark baseline used this command:

```powershell
node .\scripts\search-benchmark.js 1000 200 25 2 mixed
```

Baseline median results:

| backend | rebuild | warm load | search loop | save | update loop | footprint |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| json | 2998.21ms | 167.41ms | 106479.81ms | 102.49ms | 2105.92ms | 9.32 MB |
| sqlite | 3149.68ms | 118.03ms | 99219.94ms | 61.16ms | 1683.20ms | 9.32 MB |

That puts the JSON single-search time at about 532.4ms for this corpus size.

## First-pass strategies

1. Replace O(n) document/enrichment lookups with path-indexed caches.
   Search was rescanning all search documents to resolve each candidate path. A path-keyed cache removes that repeated full-map work.

2. Precompute ranker-ready lowercase and joined field views.
   Ranking was rebuilding lowercase arrays, flattened field strings, and lexical term lists for every document scored. Those values are now built once with the search document.

3. Cache flattened semantic chunks.
   Semantic retrieval was flattening all note chunks on every query. That list is now cached and invalidated when search state changes.

## Deferred strategies

1. Posting lists are still arrays in memory.
   Arrays are fine for persistence, but `Set`-backed in-memory postings would reduce membership checks and write-time duplicate guards.

2. Semantic retrieval still scores by scanning all cached chunks.
   Caching the flat list helps, but the next step would be a chunk-term lookup so semantic candidate generation stops being corpus-wide.

## Validation plan

Run the same benchmark before and after the first-pass changes:

```powershell
node .\scripts\search-benchmark.js 1000 200 25 2 mixed
```

Use the benchmark delta to decide whether to continue with posting-structure work or redirect effort elsewhere.

## Second-pass result

The next pass replaced prefix and substring candidate scans with in-memory posting lookup structures:

- sorted term arrays per field for prefix range lookup
- trigram term indexes per field for substring narrowing

Using the same benchmark command, the median results moved again from the first-pass optimized baseline:

| backend | rebuild | warm load | search loop | save | update loop | footprint |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| json | 4211.97ms | 191.28ms | 3216.77ms | 86.33ms | 2192.15ms | 11.56 MB |
| sqlite | 3586.76ms | 181.89ms | 2383.00ms | 66.05ms | 1885.96ms | 11.56 MB |

to:

| backend | rebuild | warm load | search loop | save | update loop | footprint |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| json | 3596.04ms | 182.48ms | 1844.82ms | 77.81ms | 1923.35ms | 11.56 MB |
| sqlite | 3220.55ms | 162.96ms | 1661.25ms | 56.11ms | 1821.41ms | 11.56 MB |

That brings the JSON single-search time on the 1,000-note mixed corpus down again from about 16.1ms/search to about 9.2ms/search.
