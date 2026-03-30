const SearchManager = require('../src/searchManager');

describe('searchHybridRanking', () => {
  test('semantic candidates improve prose recall when lexical retrieval misses', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        prose: {
          slug: 'release-plan',
          path: 'notes/release-plan.md',
          title: 'Release Plan',
          noteType: 'prose',
          plainContent: 'This note explains the release timeline for customer communication.',
          headings: ['Timeline'],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['release', 'plan'],
            titleExactTerms: ['release', 'plan'],
            bodyTerms: ['this', 'note', 'explains', 'the', 'release', 'timeline', 'for', 'customer', 'communication'],
            headingTerms: ['timeline'],
            tagTerms: [],
            linkTerms: [],
            taskTerms: [],
            commandTerms: [],
            codeTerms: [],
            identifierTerms: []
          }
        }
      },
      searchPostings: {},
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
    }, {}, { enableSemanticSearch: true });

    const result = await searchManager.search('rollout schedule');
    expect(result.results[0].path).toBe('notes/release-plan.md');
    expect(result.results[0].explanation).toBe('Semantic section match');
    expect(result.results[0].snippet).toContain('release timeline');
  });

  test('exact identifier matches still outrank semantic prose matches', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        exact: {
          path: 'notes/command.md',
          title: 'Deploy Command',
          noteType: 'mixed',
          plainContent: 'Use this deploy command.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: ['sf deploy metadata --target-org prod'],
          codeBlocks: [],
          fields: {
            titleTerms: ['deploy', 'command'],
            titleExactTerms: ['deploy', 'command'],
            bodyTerms: ['use', 'this', 'deploy', 'command'],
            headingTerms: [],
            tagTerms: [],
            linkTerms: [],
            taskTerms: [],
            commandTerms: ['sf', 'deploy', 'metadata', 'target', 'org', 'prod'],
            codeTerms: [],
            identifierTerms: ['sf', 'deploy', 'metadata', '--target-org', 'prod']
          }
        },
        prose: {
          path: 'notes/release-plan.md',
          title: 'Release Plan',
          noteType: 'prose',
          plainContent: 'A rollout schedule for production work.',
          headings: ['Timeline'],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['release', 'plan'],
            titleExactTerms: ['release', 'plan'],
            bodyTerms: ['a', 'rollout', 'schedule', 'for', 'production', 'work'],
            headingTerms: ['timeline'],
            tagTerms: [],
            linkTerms: [],
            taskTerms: [],
            commandTerms: [],
            codeTerms: [],
            identifierTerms: []
          }
        }
      },
      searchPostings: {
        identifier: {
          '--target-org': ['notes/command.md']
        }
      },
      searchChunks: {
        'release-plan': [
          {
            path: 'notes/release-plan.md',
            noteType: 'prose',
            chunkId: 'release-plan#1',
            heading: 'Timeline',
            text: 'A rollout schedule for production work.',
            semanticTerms: ['rollout', 'schedule', 'release', 'timeline', 'deployment']
          }
        ]
      }
    }, {}, { enableSemanticSearch: true });

    const result = await searchManager.search('--target-org');
    expect(result.results[0].path).toBe('notes/command.md');
    expect(result.results[0].explanation).toBe('Command phrase match');
  });
});
