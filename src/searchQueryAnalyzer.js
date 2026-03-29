const {
  extractExactTerms,
  isExactishQuery,
  normalizeTextToTerms
} = require('./searchTextUtils');

function analyzeQuery(query) {
  const raw = String(query || '').trim();
  const lower = raw.toLowerCase();

  return {
    raw,
    lower,
    isExactish: isExactishQuery(raw),
    exactTerms: extractExactTerms(raw),
    normalizedTerms: normalizeTextToTerms(raw)
  };
}

module.exports = {
  analyzeQuery
};
