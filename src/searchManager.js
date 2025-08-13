class SearchManager {
  constructor(indexManager) {
    this.indexManager = indexManager;
  }

  // Simple phrase vs token search
  search(query) {
    const q = query.trim();
    if (!q) return { titleMatches: [], contentMatches: [] };
    const titleMatches = this.indexManager.searchByTitle(q);
    // phrase search: if query has spaces, filter content results to those containing phrase tokens
    let contentMatches = this.indexManager.searchByContent(q.toLowerCase());
    if (q.includes(' ')) {
      const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      // naive intersection: keep file if all terms appear via token search individually
      const perTermSets = terms.map(t => new Set(this.indexManager.searchByContent(t)));
      contentMatches = contentMatches.filter(f => perTermSets.every(set => set.has(f)));
    }
    return { titleMatches, contentMatches };
  }
}

module.exports = SearchManager;
