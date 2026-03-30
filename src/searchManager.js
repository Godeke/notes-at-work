const { analyzeQuery } = require('./searchQueryAnalyzer');
const SearchRanker = require('./searchRanker');
const SearchSemanticRetriever = require('./searchSemanticRetriever');
const { boundedLevenshtein } = require('./searchTextUtils');

class SearchManager {
  constructor(indexManager, fileManager, options = {}) {
    this.indexManager = indexManager;
    this.fileManager = fileManager;
    this.ranker = new SearchRanker();
    this.semanticRetriever = new SearchSemanticRetriever({
      enabled: !!options.enableSemanticSearch
    });
    this.fuzzyBucketCache = null;
    this.fuzzyBucketVersion = null;
  }

  async search(query) {
    const analysis = analyzeQuery(query);
    if (!analysis.raw) return { titleMatches: [], contentMatches: [], results: [] };

    const candidateInfo = this.getCandidateInfo(analysis);
    const results = Array.from(candidateInfo.entries())
      .map(([candidatePath, meta]) => {
        const document = this.findDocumentByPath(candidatePath);
        if (!document) return null;
        const ranking = this.ranker.scoreDocument(document, analysis, {
          ...meta,
          enrichment: this.findEnrichmentByPath(candidatePath)
        });
        if (!ranking) return null;

        return {
          path: document.path,
          title: document.title,
          snippet: this.buildSnippet(document, analysis, ranking),
          matchType: ranking.matchType,
          noteType: document.noteType || 'mixed',
          usedEnrichment: !!ranking.usedEnrichment,
          enrichmentSource: this.getEnrichmentSource(ranking),
          explanation: this.humanizeExplanation(ranking.explanation, ranking),
          score: ranking.score,
          matchedTerms: ranking.matchedTerms
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.title.localeCompare(b.title);
      });

    return {
      titleMatches: results.filter(result => result.matchType === 'title').map(result => result.path),
      contentMatches: results.filter(result => result.matchType !== 'title').map(result => result.path),
      results
    };
  }

  getSearchableNotePaths() {
    return Array.from(new Set(Object.keys(this.indexManager.searchDocuments || {})));
  }

  findDocumentByPath(candidatePath) {
    const documents = Object.values(this.indexManager.searchDocuments || {});
    return documents.find(document => document && document.path === candidatePath) || null;
  }

  findEnrichmentByPath(candidatePath) {
    const document = this.findDocumentByPath(candidatePath);
    if (!document) return null;
    const slug = document.slug || String(candidatePath || '').split('/').pop().replace(/\.md$/i, '');
    if (!slug) return null;
    return this.indexManager.searchEnrichment
      ? this.indexManager.searchEnrichment[slug] || null
      : null;
  }

  ensureFuzzyBucketCache() {
    const version = Number(this.indexManager.searchPostingsVersion || 0);
    if (this.fuzzyBucketCache && this.fuzzyBucketVersion === version) {
      return this.fuzzyBucketCache;
    }

    const buckets = {};
    for (const [field, fieldPostings] of Object.entries(this.indexManager.searchPostings || {})) {
      const byLength = {};
      for (const term of Object.keys(fieldPostings || {})) {
        const length = String(term || '').length;
        if (!length) continue;
        const firstChar = String(term || '').charAt(0);
        if (!byLength[length]) {
          byLength[length] = { all: [], byFirstChar: {} };
        }
        byLength[length].all.push(term);
        if (!byLength[length].byFirstChar[firstChar]) {
          byLength[length].byFirstChar[firstChar] = [];
        }
        byLength[length].byFirstChar[firstChar].push(term);
      }
      buckets[field] = byLength;
    }

    this.fuzzyBucketCache = buckets;
    this.fuzzyBucketVersion = version;
    return buckets;
  }

  getCandidateInfo(analysis) {
    const postings = this.indexManager.searchPostings || {};
    const fuzzyBuckets = this.ensureFuzzyBucketCache();
    const semanticCandidates = this.semanticRetriever.retrieve(analysis, this.indexManager);
    const candidates = new Map();

    const markCandidate = (candidatePath, meta = {}) => {
      const current = candidates.get(candidatePath) || { fuzzyMatched: false, semanticMatch: null };
      candidates.set(candidatePath, {
        fuzzyMatched: current.fuzzyMatched || !!meta.fuzzyMatched,
        semanticMatch: meta.semanticMatch || current.semanticMatch || null
      });
    };

    const collect = (field, term) => {
      const fieldPostings = postings[field] || {};
      for (const [postedTerm, paths] of Object.entries(fieldPostings)) {
        if (!postedTerm || !Array.isArray(paths)) continue;
        if (postedTerm === term || postedTerm.startsWith(term) || (term.length >= 4 && postedTerm.includes(term))) {
          paths.forEach(candidatePath => markCandidate(candidatePath));
        }
      }
    };

    const collectFuzzy = (field, term) => {
      const fieldPostings = postings[field] || {};
      const fieldBuckets = fuzzyBuckets[field] || {};
      const maxDistance = term.length >= 5 ? 2 : 1;
      const lengthsToCheck = [];
      for (let length = term.length - maxDistance; length <= term.length + maxDistance; length += 1) {
        if (length >= 4) lengthsToCheck.push(length);
      }
      const firstChar = term.charAt(0);
      let candidateTerms = [];

      lengthsToCheck.forEach((length) => {
        const bucket = fieldBuckets[length];
        if (!bucket) return;
        const firstCharTerms = bucket.byFirstChar[firstChar] || [];
        candidateTerms.push(...firstCharTerms);
      });

      if (candidateTerms.length === 0) {
        lengthsToCheck.forEach((length) => {
          const bucket = fieldBuckets[length];
          if (!bucket) return;
          candidateTerms.push(...bucket.all);
        });
      }

      const uniqueCandidateTerms = Array.from(new Set(candidateTerms));
      for (const postedTerm of uniqueCandidateTerms) {
        const paths = fieldPostings[postedTerm];
        if (!postedTerm || !Array.isArray(paths)) continue;
        if (term.length < 4) continue;
        if (boundedLevenshtein(postedTerm, term, maxDistance) <= maxDistance) {
          paths.forEach(candidatePath => markCandidate(candidatePath, { fuzzyMatched: true }));
        }
      }
    };

    const collectEnrichment = () => {
      Object.entries(this.indexManager.searchEnrichment || {}).forEach(([slug, enrichment]) => {
        const document = this.indexManager.searchDocuments[slug];
        if (!document || !document.path || !enrichment) return;

        const aliasText = (enrichment.aliases || []).map(value => String(value || '').toLowerCase());
        const keywordText = (enrichment.keywords || []).map(value => String(value || '').toLowerCase());
        const summaryText = String(enrichment.summary || '').toLowerCase();
        const fields = [aliasText, keywordText];
        const matches = (analysis.normalizedTerms || []).every((term) => {
          if (!term) return false;
          if (summaryText && summaryText.includes(term)) return true;
          return fields.some(values => values.some(value => (
            value === term ||
            value.startsWith(term) ||
            (term.length >= 4 && value.includes(term))
          )));
        });

        if (matches) {
          markCandidate(document.path, { enrichmentMatched: true });
        }
      });
    };

    for (const term of analysis.normalizedTerms || []) {
      collect('title', term);
      collect('body', term);
      collect('heading', term);
      collect('tag', term);
      collect('link', term);
      collect('task', term);
      collect('command', term);
      collect('code', term);
      collect('identifier', term);
    }

    for (const term of analysis.exactTerms || []) {
      collect('titleExact', term);
      collect('identifier', term);
      collect('command', term);
      collect('code', term);
    }

    if (candidates.size === 0) {
      for (const term of analysis.normalizedTerms || []) {
        collectFuzzy('title', term);
        collectFuzzy('body', term);
        collectFuzzy('heading', term);
        collectFuzzy('task', term);
        collectFuzzy('link', term);
        collectFuzzy('command', term);
        collectFuzzy('code', term);
        collectFuzzy('identifier', term);
      }
    }

    if (candidates.size === 0) {
      collectEnrichment();
    }

    semanticCandidates.forEach((semanticMatch, candidatePath) => {
      markCandidate(candidatePath, { semanticMatch });
    });

    if (candidates.size === 0) {
      Object.values(this.indexManager.searchDocuments || {}).forEach(document => {
        if (document && document.path) {
          markCandidate(document.path);
        }
      });
    }

    return candidates;
  }

  humanizeExplanation(explanation, ranking = {}) {
    const value = String(explanation || 'body');
    const normalized = value.replace(/\s+/g, ' ').trim();
    const mapped = {
      'phrase title': 'Title phrase match',
      'phrase body': 'Body phrase match',
      'phrase heading': 'Heading phrase match',
      'phrase task': 'Task phrase match',
      'phrase link': 'Linked note phrase match',
      'phrase command': 'Command phrase match',
      'phrase code': 'Code phrase match',
      'phrase identifier': 'Identifier phrase match',
      'phrase alias': 'Alias phrase match',
      'phrase summary': 'Summary phrase match',
      'exact title': 'Title match',
      'exact body': 'Body match',
      'exact heading': 'Heading match',
      'exact task': 'Task match',
      'exact link': 'Linked note match',
      'exact command': 'Command match',
      'exact code': 'Code match',
      'exact identifier': 'Identifier match',
      'exact alias': 'Alias match',
      'exact keyword': 'Keyword match',
      'exact summary': 'Summary match',
      'prefix title': 'Prefix title match',
      'prefix body': 'Prefix body match',
      'prefix heading': 'Prefix heading match',
      'prefix task': 'Prefix task match',
      'prefix link': 'Prefix linked note match',
      'prefix command': 'Prefix command match',
      'prefix code': 'Prefix code match',
      'prefix identifier': 'Prefix identifier match',
      'prefix alias': 'Prefix alias match',
      'prefix keyword': 'Prefix keyword match',
      'prefix summary': 'Prefix summary match',
      'substring title': 'Partial title match',
      'substring body': 'Partial body match',
      'substring heading': 'Partial heading match',
      'substring task': 'Partial task match',
      'substring link': 'Partial linked note match',
      'substring command': 'Partial command match',
      'substring code': 'Partial code match',
      'substring identifier': 'Partial identifier match',
      'substring alias': 'Partial alias match',
      'substring keyword': 'Partial keyword match',
      'substring summary': 'Partial summary match',
      'exactish identifier': 'Identifier match',
      'fuzzy exact title': 'Fuzzy title match',
      'fuzzy exact body': 'Fuzzy body match',
      'fuzzy exact heading': 'Fuzzy heading match',
      'fuzzy exact task': 'Fuzzy task match',
      'fuzzy exact link': 'Fuzzy linked note match',
      'fuzzy exact command': 'Fuzzy command match',
      'fuzzy exact code': 'Fuzzy code match',
      'fuzzy exact identifier': 'Fuzzy identifier match',
      'fuzzy prefix title': 'Fuzzy title match',
      'fuzzy prefix body': 'Fuzzy body match',
      'fuzzy prefix heading': 'Fuzzy heading match',
      'fuzzy prefix task': 'Fuzzy task match',
      'fuzzy prefix link': 'Fuzzy linked note match',
      'fuzzy prefix command': 'Fuzzy command match',
      'fuzzy prefix code': 'Fuzzy code match',
      'fuzzy prefix identifier': 'Fuzzy identifier match',
      'fuzzy substring title': 'Fuzzy title match',
      'fuzzy substring body': 'Fuzzy body match',
      'fuzzy substring heading': 'Fuzzy heading match',
      'fuzzy substring task': 'Fuzzy task match',
      'fuzzy substring link': 'Fuzzy linked note match',
      'fuzzy substring command': 'Fuzzy command match',
      'fuzzy substring code': 'Fuzzy code match',
      'fuzzy substring identifier': 'Fuzzy identifier match',
      'fuzzy phrase title': 'Fuzzy title match',
      'fuzzy phrase body': 'Fuzzy body match',
      'fuzzy phrase heading': 'Fuzzy heading match',
      'fuzzy phrase task': 'Fuzzy task match',
      'fuzzy phrase link': 'Fuzzy linked note match',
      'fuzzy phrase command': 'Fuzzy command match',
      'fuzzy phrase code': 'Fuzzy code match',
      'fuzzy phrase identifier': 'Fuzzy identifier match',
      'fuzzy exactish identifier': 'Fuzzy identifier match',
      'semantic semantic': 'Semantic section match'
    };
    const humanized = mapped[normalized] || normalized;
    if (ranking.usedEnrichment && !['alias', 'keyword', 'summary'].includes(ranking.matchType)) {
      return `${humanized} with enrichment`;
    }
    return humanized;
  }

  getEnrichmentSource(ranking = {}) {
    if (!ranking.usedEnrichment) return null;
    if (['alias', 'keyword', 'summary'].includes(ranking.matchType)) {
      return ranking.matchType;
    }
    return 'support';
  }

  buildSnippet(document, analysis, ranking) {
    const fallback = String(document.plainContent || '').replace(/\s+/g, ' ').trim();
    const bestField = ranking.matchType;
    const matchText = String(ranking.matchValue || ranking.matchTerm || '').toLowerCase();
    const findBestLine = (values, formatter = value => value) => {
      const list = (values || []).map(value => String(value || ''));
      if (!list.length) return null;
      const matched = list.find(value => {
        const lower = value.toLowerCase();
        return matchText && lower.includes(matchText);
      });
      return formatter(matched || list[0]);
    };

    if (bestField === 'heading' && document.headings && document.headings.length > 0) {
      return findBestLine(document.headings);
    }
    if (bestField === 'task' && document.tasks && document.tasks.length > 0) {
      return findBestLine(document.tasks);
    }
    if (bestField === 'link' && document.links && document.links.length > 0) {
      return findBestLine(document.links, value => `Linked note: ${value}`);
    }
    if (bestField === 'command' && document.commandLines && document.commandLines.length > 0) {
      return findBestLine(document.commandLines);
    }
    if (bestField === 'code' && document.codeBlocks && document.codeBlocks.length > 0) {
      const matchedBlock = document.codeBlocks.find(block => {
        const lower = String(block.text || '').toLowerCase();
        return matchText && lower.includes(matchText);
      }) || document.codeBlocks[0];
      const code = String(matchedBlock.text || '').replace(/\s+/g, ' ').trim();
      return code.length > 140 ? `${code.slice(0, 140)}...` : code;
    }
    if (bestField === 'semantic' && ranking && ranking.matchValue) {
      const semanticText = String(ranking.matchValue || '').replace(/\s+/g, ' ').trim();
      return semanticText.length > 180 ? `${semanticText.slice(0, 180)}...` : semanticText;
    }
    const enrichment = this.indexManager.searchEnrichment
      ? this.findEnrichmentByPath(document.path) || null
      : null;
    if (bestField === 'alias' && enrichment && Array.isArray(enrichment.aliases) && enrichment.aliases.length > 0) {
      return findBestLine(enrichment.aliases, value => `Alias: ${value}`);
    }
    if (bestField === 'keyword' && enrichment && Array.isArray(enrichment.keywords) && enrichment.keywords.length > 0) {
      return findBestLine(enrichment.keywords, value => `Keyword: ${value}`);
    }
    if (bestField === 'summary' && enrichment && enrichment.summary) {
      return String(enrichment.summary);
    }
    if (!fallback) return document.title || '';

    const searchTerms = (analysis.exactTerms.length ? analysis.exactTerms : analysis.normalizedTerms)
      .map(term => String(term || '').toLowerCase())
      .filter(Boolean);
    const lowerContent = fallback.toLowerCase();
    let matchIndex = -1;
    let matchLength = 0;

    for (const term of searchTerms) {
      const idx = lowerContent.indexOf(term);
      if (idx !== -1 && (matchIndex === -1 || idx < matchIndex)) {
        matchIndex = idx;
        matchLength = term.length;
      }
    }

    if (matchIndex === -1) {
      return fallback.length > 140 ? `${fallback.slice(0, 140)}...` : fallback;
    }

    const radius = 70;
    const start = Math.max(0, matchIndex - radius);
    const end = Math.min(fallback.length, matchIndex + matchLength + radius);
    const prefix = start > 0 ? '...' : '';
    const suffix = end < fallback.length ? '...' : '';
    return `${prefix}${fallback.slice(start, end).trim()}${suffix}`;
  }
}

module.exports = SearchManager;
