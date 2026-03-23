class SearchManager {
  constructor(indexManager, fileManager) {
    this.indexManager = indexManager;
    this.fileManager = fileManager;
  }

  // Simple phrase vs token search
  async search(query) {
    const q = query.trim();
    if (!q) return { titleMatches: [], contentMatches: [], results: [] };
    const titleMatches = this.indexManager.searchByTitle(q);
    // phrase search: if query has spaces, filter content results to those containing phrase tokens
    let contentMatches = this.indexManager.searchByContent(q.toLowerCase());
    if (q.includes(' ')) {
      const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      // naive intersection: keep file if all terms appear via token search individually
      const perTermSets = terms.map(t => new Set(this.indexManager.searchByContent(t)));
      contentMatches = contentMatches.filter(f => perTermSets.every(set => set.has(f)));
    }

    const uniquePaths = Array.from(new Set([...titleMatches, ...contentMatches]));
    const titlePathSet = new Set(titleMatches);
    const contentPathSet = new Set(contentMatches);
    const results = await Promise.all(uniquePaths.map(async (notePath) => {
      const note = await this.fileManager.readNote(notePath);
      const title = (note.metadata && note.metadata.title) || notePath.split('/').pop().replace(/\.md$/, '');
      const snippet = this.buildSnippet(note.content || '', q, title);
      return {
        path: notePath,
        title,
        snippet,
        matchType: titlePathSet.has(notePath) && contentPathSet.has(notePath)
          ? 'title+content'
          : (titlePathSet.has(notePath) ? 'title' : 'content')
      };
    }));

    return { titleMatches, contentMatches, results };
  }

  buildSnippet(content, query, title) {
    const normalized = String(content || '').replace(/\s+/g, ' ').trim();
    if (!normalized) return title || '';

    const lowerContent = normalized.toLowerCase();
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    let matchIndex = -1;
    let matchLength = 0;

    for (const term of terms) {
      const idx = lowerContent.indexOf(term);
      if (idx !== -1 && (matchIndex === -1 || idx < matchIndex)) {
        matchIndex = idx;
        matchLength = term.length;
      }
    }

    if (matchIndex === -1) {
      const fallback = normalized.slice(0, 140).trim();
      return normalized.length > 140 ? `${fallback}...` : fallback;
    }

    const radius = 70;
    const start = Math.max(0, matchIndex - radius);
    const end = Math.min(normalized.length, matchIndex + matchLength + radius);
    const prefix = start > 0 ? '...' : '';
    const suffix = end < normalized.length ? '...' : '';
    return `${prefix}${normalized.slice(start, end).trim()}${suffix}`;
  }
}

module.exports = SearchManager;
