function splitCamelCase(token) {
  return String(token || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

function normalizeToken(token) {
  return String(token || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function uniqueTerms(terms) {
  return Array.from(new Set((terms || []).filter(Boolean)));
}

function extractExactTerms(text) {
  const matches = String(text || '').match(/--?[A-Za-z0-9][A-Za-z0-9._:\\/-]*|[A-Za-z0-9][A-Za-z0-9._:\\/-]*/g);
  return uniqueTerms((matches || []).map(token => token.toLowerCase()));
}

function normalizeTextToTerms(text) {
  return uniqueTerms(
    splitCamelCase(text)
      .toLowerCase()
      .replace(/[_./\\:-]+/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .map(normalizeToken)
      .filter(Boolean)
  );
}

function isExactishQuery(query) {
  return /[\\/_:.()[\]-]|--|\b[a-z]+:[a-z]+\b/i.test(String(query || ''));
}

module.exports = {
  extractExactTerms,
  isExactishQuery,
  normalizeTextToTerms,
  normalizeToken,
  splitCamelCase,
  uniqueTerms
};
