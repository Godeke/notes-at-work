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

function boundedLevenshtein(a, b, maxDistance = 2) {
  const left = String(a || '');
  const right = String(b || '');
  if (left === right) return 0;
  if (!left.length) return right.length <= maxDistance ? right.length : maxDistance + 1;
  if (!right.length) return left.length <= maxDistance ? left.length : maxDistance + 1;
  if (Math.abs(left.length - right.length) > maxDistance) return maxDistance + 1;

  let previous = new Array(right.length + 1);
  let current = new Array(right.length + 1);

  for (let j = 0; j <= right.length; j += 1) previous[j] = j;

  for (let i = 1; i <= left.length; i += 1) {
    current[0] = i;
    let rowMin = current[0];

    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost
      );
      rowMin = Math.min(rowMin, current[j]);
    }

    if (rowMin > maxDistance) return maxDistance + 1;

    const swap = previous;
    previous = current;
    current = swap;
  }

  return previous[right.length];
}

module.exports = {
  boundedLevenshtein,
  extractExactTerms,
  isExactishQuery,
  normalizeTextToTerms,
  normalizeToken,
  splitCamelCase,
  uniqueTerms
};
