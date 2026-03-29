const SearchManager = require('../src/searchManager');

describe('SearchManager', () => {
  test('matches terms across title and body without rereading files', async () => {
    const searchManager = new SearchManager(
      {
        searchDocuments: {
          alpha: {
            path: 'notes/project-alpha.md',
            title: 'Project Alpha',
            plainContent: 'This note tracks delivery deadlines.',
            headings: ['Overview'],
            tasks: [],
            links: [],
            commandLines: [],
            codeBlocks: [],
            fields: {
              titleTerms: ['project', 'alpha'],
              titleExactTerms: ['project', 'alpha'],
              bodyTerms: ['this', 'note', 'tracks', 'delivery', 'deadlines'],
              headingTerms: ['overview'],
              tagTerms: [],
              linkTerms: [],
              taskTerms: [],
              commandTerms: [],
              codeTerms: [],
              identifierTerms: []
            }
          }
        }
      },
      {
        readNote: jest.fn(() => {
          throw new Error('search should not read note files');
        })
      }
    );

    const result = await searchManager.search('alpha deadlines');
    expect(result.results).toHaveLength(1);
    expect(result.results[0].path).toBe('notes/project-alpha.md');
  });

  test('ranks command exact matches ahead of body-only prose matches', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        command: {
          path: 'notes/command.md',
          title: 'Deploy Command',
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
          path: 'notes/prose.md',
          title: 'Deployment Notes',
          plainContent: 'Remember the target org before the deployment window opens.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['deployment', 'notes'],
            titleExactTerms: ['deployment', 'notes'],
            bodyTerms: ['remember', 'the', 'target', 'org', 'before', 'the', 'deployment', 'window', 'opens'],
            headingTerms: [],
            tagTerms: [],
            linkTerms: [],
            taskTerms: [],
            commandTerms: [],
            codeTerms: [],
            identifierTerms: []
          }
        }
      }
    }, {});

    const result = await searchManager.search('--target-org');
    expect(result.results[0].path).toBe('notes/command.md');
    expect(result.results[0].matchType).toBe('command');
  });
});
