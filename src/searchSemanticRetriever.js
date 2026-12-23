const { porterStem } = require('./porterStemmer');
const { BUILT_IN_LOOKUP } = require('./searchSynonyms');
const { normalizeTextToTerms } = require('./searchTextUtils');

const STEM_MATCH_SCORE = 6;
const SYNONYM_MATCH_SCORE = 4;

class SearchSemanticRetriever {
  constructor(options = {}) {
    this.options = Object.assign({
      enabled: false,
      minChunkCount: 1,
      maxResults: 8,
      proseNoteTypes: new Set(['prose', 'mixed'])
    }, options);
    this.chunkCache = null;
    this.chunkCacheVersion = null;
    this.chunkStems = new WeakMap();
  }

  isEnabled() {
    return this.options.enabled !== false;
  }

  shouldRetrieve(analysis, indexManager) {
    if (!this.isEnabled()) return false;
    if (!analysis || !analysis.raw || analysis.isExactish) return false;
    if ((analysis.normalizedTerms || []).length === 0) return false;

    const chunkCount = Object.values(indexManager.searchChunks || {})
      .reduce((total, chunks) => total + (Array.isArray(chunks) ? chunks.length : 0), 0);

    return chunkCount >= this.options.minChunkCount;
  }

  getAllChunks(indexManager) {
    const version = Number(indexManager.searchStateVersion || indexManager.searchPostingsVersion || 0);
    if (this.chunkCache && this.chunkCacheVersion === version) {
      return this.chunkCache;
    }

    this.chunkCache = Object.values(indexManager.searchChunks || {})
      .flatMap(chunks => Array.isArray(chunks) ? chunks : []);
    this.chunkCacheVersion = version;
    return this.chunkCache;
  }

  // Stems come from the stored chunk text, so a change to the stemmer or the
  // synonyms never requires an index rebuild.
  getChunkStems(chunk) {
    let stems = this.chunkStems.get(chunk);
    if (!stems) {
      const terms = normalizeTextToTerms(`${chunk.heading || ''}\n${chunk.text || ''}`);
      stems = new Set(terms.map(porterStem));
      this.chunkStems.set(chunk, stems);
    }
    return stems;
  }

  retrieve(analysis, indexManager, synonymLookup = BUILT_IN_LOOKUP) {
    if (!this.shouldRetrieve(analysis, indexManager)) return new Map();

    const queryTerms = (analysis.normalizedTerms || []).map(term => {
      const stem = porterStem(term);
      return { term, stem, synonyms: Array.from(synonymLookup.get(stem) || []) };
    });

    const byPath = new Map();
    this.getAllChunks(indexManager).forEach((chunk) => {
      if (!chunk || !chunk.path) return;
      if (!this.options.proseNoteTypes.has(chunk.noteType || 'mixed')) return;

      const chunkStems = this.getChunkStems(chunk);
      let score = 0;
      for (const { stem, synonyms } of queryTerms) {
        if (chunkStems.has(stem)) {
          score += STEM_MATCH_SCORE;
        } else if (synonyms.some(synonym => chunkStems.has(synonym))) {
          score += SYNONYM_MATCH_SCORE;
        } else {
          return;
        }
      }

      const current = byPath.get(chunk.path);
      if (!current || score > current.score) {
        byPath.set(chunk.path, {
          score,
          chunkId: chunk.chunkId,
          heading: chunk.heading || '',
          text: chunk.text || '',
          matchedTerms: queryTerms.map(({ term }) => term)
        });
      }
    });

    return new Map(
      Array.from(byPath.entries())
        .sort((left, right) => right[1].score - left[1].score)
        .slice(0, this.options.maxResults)
    );
  }
}

module.exports = SearchSemanticRetriever;
