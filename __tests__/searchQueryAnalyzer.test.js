const { analyzeQuery } = require('../src/searchQueryAnalyzer');

describe('searchQueryAnalyzer', () => {
  test('classifies code-like queries as exact-ish', () => {
    const analysis = analyzeQuery('--target-org prod');

    expect(analysis.isExactish).toBe(true);
    expect(analysis.exactTerms).toEqual(expect.arrayContaining(['--target-org', 'prod']));
    expect(analysis.normalizedTerms).toEqual(expect.arrayContaining(['target', 'org', 'prod']));
  });

  test('classifies natural language queries without exact-ish punctuation', () => {
    const analysis = analyzeQuery('project delivery deadlines');

    expect(analysis.isExactish).toBe(false);
    expect(analysis.normalizedTerms).toEqual(['project', 'delivery', 'deadlines']);
  });
});
