const { normalizeTextToTerms, uniqueTerms } = require('./searchTextUtils');

const SEMANTIC_GROUPS = [
  ['release', 'rollout', 'deployment', 'deploy', 'launch', 'ship'],
  ['schedule', 'timeline', 'milestone', 'roadmap', 'plan', 'calendar'],
  ['deadline', 'due', 'target', 'date'],
  ['incident', 'outage', 'failure', 'disruption'],
  ['customer', 'client', 'account', 'tenant'],
  ['meeting', 'discussion', 'sync', 'review'],
  ['design', 'architecture', 'approach', 'pattern'],
  ['task', 'checklist', 'todo', 'action'],
  ['summary', 'overview', 'purpose', 'context'],
  ['risk', 'issue', 'problem', 'concern']
];

const SEMANTIC_LOOKUP = SEMANTIC_GROUPS.reduce((acc, group) => {
  group.forEach((term) => {
    acc[term] = group.filter(candidate => candidate !== term);
  });
  return acc;
}, Object.create(null));

function stemSemanticTerm(term) {
  const value = String(term || '').toLowerCase();
  if (value.length <= 3) return value;
  if (value.endsWith('ies') && value.length > 4) return `${value.slice(0, -3)}y`;
  if (value.endsWith('ing') && value.length > 5) return value.slice(0, -3);
  if (value.endsWith('ed') && value.length > 4) return value.slice(0, -2);
  if (value.endsWith('es') && value.length > 4) return value.slice(0, -2);
  if (value.endsWith('s') && value.length > 4) return value.slice(0, -1);
  return value;
}

function expandSemanticTerms(terms = []) {
  const expanded = new Set();

  (terms || []).forEach((term) => {
    const normalized = String(term || '').toLowerCase();
    const stemmed = stemSemanticTerm(normalized);
    if (normalized) expanded.add(normalized);
    if (stemmed) expanded.add(stemmed);

    const synonyms = [
      ...(SEMANTIC_LOOKUP[normalized] || []),
      ...(SEMANTIC_LOOKUP[stemmed] || [])
    ];
    synonyms.forEach((synonym) => {
      expanded.add(synonym);
      expanded.add(stemSemanticTerm(synonym));
    });
  });

  return Array.from(expanded);
}

function buildSemanticTerms(text) {
  const baseTerms = normalizeTextToTerms(text);
  const expanded = expandSemanticTerms(baseTerms);
  return uniqueTerms([...baseTerms, ...expanded]);
}

module.exports = {
  buildSemanticTerms,
  expandSemanticTerms,
  stemSemanticTerm
};
