const { porterStem } = require('../src/porterStemmer');

describe('porterStem', () => {
  test.each([
    [['invoice', 'invoices', 'invoiced', 'invoicing'], 'invoic'],
    [['plan', 'plans', 'planned', 'planning'], 'plan'],
    [['renew', 'renewal', 'renewals', 'renewing'], 'renew'],
    [['deploy', 'deploys', 'deployed', 'deploying'], 'deploi'],
    [['policy', 'policies'], 'polici'],
    [['relate', 'related', 'relating'], 'relat']
  ])('reduces %j to one stem', (words, stem) => {
    expect(words.map(porterStem)).toEqual(words.map(() => stem));
  });

  // Expected values from the published Porter vocabulary.
  test.each([
    ['caresses', 'caress'],
    ['agreed', 'agre'],
    ['hopping', 'hop'],
    ['falling', 'fall'],
    ['rational', 'ration'],
    ['generalizations', 'gener'],
    ['controlling', 'control'],
    ['yearly', 'yearli']
  ])('stems %s to %s', (word, stem) => {
    expect(porterStem(word)).toBe(stem);
  });

  test('leaves short words, numbers, and identifiers unchanged', () => {
    expect(['is', '2026', 'v2s', '__proto__', ''].map(porterStem)).toEqual(['is', '2026', 'v2s', '__proto__', '']);
  });
});
