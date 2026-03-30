const { buildSearchChunks } = require('../src/searchChunkBuilder');

describe('searchChunkBuilder', () => {
  test('chunks long notes deterministically by heading and paragraph group', () => {
    const chunks = buildSearchChunks({
      slug: 'release-plan',
      path: 'notes/release-plan.md',
      title: 'Release Plan',
      noteType: 'prose',
      content: [
        '# Purpose',
        '',
        'The release plan tracks launch timing and rollout ownership.',
        '',
        'It also explains how the deployment calendar shifts when risk increases.',
        '',
        '# Risks',
        '',
        'A customer outage can delay the timeline.',
        '',
        'Recovery work changes the milestone order.'
      ].join('\n')
    });

    expect(chunks.map(chunk => chunk.chunkId)).toEqual([
      'release-plan#1',
      'release-plan#2'
    ]);
    expect(chunks[0].heading).toBe('Purpose');
    expect(chunks[0].text).toContain('release plan tracks launch timing');
    expect(chunks[1].heading).toBe('Risks');
    expect(chunks[1].text).toContain('customer outage');
    expect(chunks[1].semanticTerms).toEqual(expect.arrayContaining(['timeline', 'schedule', 'milestone']));
  });
});
