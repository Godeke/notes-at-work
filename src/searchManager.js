const path = require('path');

class SearchManager {
  constructor(indexManager, fileManager) {
    this.indexManager = indexManager;
    this.fileManager = fileManager;
  }

  async search(query) {
    const q = query.trim();
    if (!q) return { titleMatches: [], contentMatches: [], results: [] };

    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const notePaths = this.getSearchableNotePaths();
    const settledResults = await Promise.all(notePaths.map(async (notePath) => {
      try {
        const fullPath = path.isAbsolute(notePath)
          ? notePath
          : path.join(this.indexManager.settings.collection_root, notePath);
        const note = await this.fileManager.readNote(fullPath);
        const title = (note.metadata && note.metadata.title) || notePath.split('/').pop().replace(/\.md$/, '');
        const normalizedTitle = title.toLowerCase();
        const normalizedContent = String(note.content || '').toLowerCase();
        const titleHit = terms.every(term => normalizedTitle.includes(term));
        const contentHit = terms.every(term => normalizedContent.includes(term));

        if (!titleHit && !contentHit) {
          return null;
        }

        const snippet = this.buildSnippet(note.content || '', q, title);
        return {
          path: notePath,
          title,
          snippet,
          matchType: titleHit && contentHit
            ? 'title+content'
            : (titleHit ? 'title' : 'content')
        };
      } catch (error) {
        if (error && error.code === 'ENOENT') {
          return null;
        }
        throw error;
      }
    }));

    const results = settledResults.filter(Boolean);
    return {
      titleMatches: results.filter(result => result.matchType !== 'content').map(result => result.path),
      contentMatches: results.filter(result => result.matchType !== 'title').map(result => result.path),
      results
    };
  }

  getSearchableNotePaths() {
    return Array.from(new Set(Object.values(this.indexManager.titleIndex || {})));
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
