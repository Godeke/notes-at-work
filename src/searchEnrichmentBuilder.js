const { normalizeTextToTerms, uniqueTerms } = require('./searchTextUtils');

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'how', 'in', 'is',
  'it', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'use', 'with', 'you', 'your'
]);

function pickSummary(title, content) {
  const text = String(content || '').replace(/\s+/g, ' ').trim();
  if (!text) return title || '';
  const sentence = text.split(/(?<=[.!?])\s+/)[0].trim();
  return sentence || text.slice(0, 180).trim();
}

function pickKeywords(title, content, headings = [], tags = [], links = [], tasks = []) {
  const weighted = [
    ...normalizeTextToTerms(title),
    ...normalizeTextToTerms(headings.join('\n')),
    ...normalizeTextToTerms(tags.join('\n')),
    ...normalizeTextToTerms(links.join('\n')),
    ...normalizeTextToTerms(tasks.join('\n')),
    ...normalizeTextToTerms(content)
  ].filter(term => term.length >= 3 && !STOPWORDS.has(term));

  const counts = new Map();
  weighted.forEach((term) => {
    counts.set(term, (counts.get(term) || 0) + 1);
  });

  return Array.from(counts.entries())
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    })
    .slice(0, 8)
    .map(([term]) => term);
}

function pickAliases(title, links = []) {
  const aliases = [];
  const normalizedTitle = String(title || '').trim();
  if (!normalizedTitle) return aliases;

  aliases.push(normalizedTitle.toLowerCase());
  aliases.push(normalizedTitle.replace(/[_-]+/g, ' ').toLowerCase());
  links.forEach(link => aliases.push(String(link || '').replace(/[_-]+/g, ' ').toLowerCase()));
  return uniqueTerms(aliases.filter(alias => alias && alias !== normalizedTitle));
}

function buildSearchEnrichment(job = {}) {
  const {
    title = '',
    content = '',
    noteType = 'mixed',
    headings = [],
    tags = [],
    links = [],
    tasks = [],
    contentHash = ''
  } = job;

  const enrichment = {
    noteType,
    contentHash,
    updatedAt: new Date().toISOString(),
    keywords: pickKeywords(title, content, headings, tags, links, tasks),
    aliases: pickAliases(title, links)
  };

  if (noteType === 'code' || noteType === 'operational') {
    enrichment.summary = null;
    return enrichment;
  }

  enrichment.summary = pickSummary(title, content);
  return enrichment;
}

module.exports = {
  buildSearchEnrichment
};
