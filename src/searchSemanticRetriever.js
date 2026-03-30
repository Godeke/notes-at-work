const { buildSemanticTerms, expandSemanticTerms } = require('./searchSemanticUtils');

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
  }

  isEnabled() {
    return this.options.enabled !== false;
  }

  shouldRetrieve(analysis, indexManager) {
    if (!this.isEnabled()) return false;
    if (!analysis || !analysis.raw || analysis.isExactish) return false;
    if ((analysis.normalizedTerms || []).length < 2) return false;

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

  retrieve(analysis, indexManager) {
    if (!this.shouldRetrieve(analysis, indexManager)) return new Map();

    const queryTerms = analysis.normalizedTerms || [];
    const querySemanticTerms = new Set(buildSemanticTerms(analysis.raw));
    const perTermConcepts = new Map();
    queryTerms.forEach((term) => {
      perTermConcepts.set(term, new Set(expandSemanticTerms([term])));
    });

    const byPath = new Map();
    this.getAllChunks(indexManager).forEach((chunk) => {
      if (!chunk || !chunk.path) return;
      if (!this.options.proseNoteTypes.has(chunk.noteType || 'mixed')) return;

      const chunkTerms = new Set(chunk.semanticTerms || []);
      const matchedTerms = queryTerms.filter((term) => {
        const concepts = perTermConcepts.get(term) || new Set([term]);
        if (chunkTerms.has(term)) return true;
        return Array.from(concepts).some(concept => chunkTerms.has(concept));
      });

      if (matchedTerms.length !== queryTerms.length) return;

      const overlap = Array.from(querySemanticTerms).filter(term => chunkTerms.has(term)).length;
      const score = matchedTerms.length * 6 + overlap / Math.max(chunkTerms.size, 8);
      const current = byPath.get(chunk.path);
      if (!current || score > current.score) {
        byPath.set(chunk.path, {
          score,
          chunkId: chunk.chunkId,
          heading: chunk.heading || '',
          text: chunk.text || '',
          matchedTerms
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
