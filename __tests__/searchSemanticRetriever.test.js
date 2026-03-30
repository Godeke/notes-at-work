const SearchSemanticRetriever = require('../src/searchSemanticRetriever');
const { analyzeQuery } = require('../src/searchQueryAnalyzer');

describe('searchSemanticRetriever', () => {
  test('finds prose chunks for conceptually related queries', () => {
    const retriever = new SearchSemanticRetriever({ enabled: true });
    const results = retriever.retrieve(
      analyzeQuery('rollout schedule'),
      {
        searchChunks: {
          'release-plan': [
            {
              path: 'notes/release-plan.md',
              noteType: 'prose',
              chunkId: 'release-plan#1',
              heading: 'Timeline',
              text: 'The release timeline depends on customer communication.',
              semanticTerms: ['release', 'timeline', 'customer', 'communication', 'rollout', 'schedule']
            }
          ]
        }
      }
    );

    expect(results.get('notes/release-plan.md')).toEqual(
      expect.objectContaining({
        chunkId: 'release-plan#1',
        matchedTerms: ['rollout', 'schedule']
      })
    );
  });

  test('skips semantic retrieval for exact-ish queries', () => {
    const retriever = new SearchSemanticRetriever({ enabled: true });
    const results = retriever.retrieve(
      analyzeQuery('--target-org'),
      {
        searchChunks: {
          command: [
            {
              path: 'notes/command.md',
              noteType: 'mixed',
              chunkId: 'command#1',
              heading: '',
              text: 'Deployment target org notes.',
              semanticTerms: ['deployment', 'target', 'org']
            }
          ]
        }
      }
    );

    expect(results.size).toBe(0);
  });
});
