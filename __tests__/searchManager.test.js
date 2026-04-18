const SearchManager = require('../src/searchManager');
const { buildSearchDocument } = require('../src/searchDocumentBuilder');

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

  test('returns a structured jump target for command matches', async () => {
    const notePath = 'notes/deploy-command.md';
    const document = buildSearchDocument({
      notePath,
      collectionRoot: 'notes',
      title: 'Deploy Command',
      content: [
        '# Runbook',
        '',
        '$ sf deploy metadata --target-org prod',
        '',
        'Confirm the production validation run.'
      ].join('\n')
    });
    const searchManager = new SearchManager({
      searchDocuments: {
        'deploy-command': document
      },
      searchPostings: {
        command: {
          deploy: ['deploy-command.md'],
          metadata: ['deploy-command.md']
        },
        identifier: {
          '--target-org': ['deploy-command.md']
        }
      }
    }, {});

    const result = await searchManager.search('--target-org');
    expect(result.results[0].jumpTarget).toEqual(
      expect.objectContaining({
        type: 'command',
        line: 2,
        text: '$ sf deploy metadata --target-org prod'
      })
    );
    expect(result.results[0].jumpTarget.start).toBeLessThan(result.results[0].jumpTarget.end);
  });

  test('returns a structured jump target for prose body matches', async () => {
    const notePath = 'notes/release-plan.md';
    const document = buildSearchDocument({
      notePath,
      collectionRoot: 'notes',
      title: 'Release Plan',
      content: [
        '# Timeline',
        '',
        'The release timeline depends on customer communication.',
        'Keep the rollout schedule visible to support teams.'
      ].join('\n')
    });
    const searchManager = new SearchManager({
      searchDocuments: {
        'release-plan': document
      },
      searchPostings: {
        body: {
          rollout: ['release-plan.md'],
          schedule: ['release-plan.md']
        }
      }
    }, {});

    const result = await searchManager.search('rollout schedule');
    expect(result.results[0].jumpTarget).toEqual(
      expect.objectContaining({
        type: 'body',
        line: 2,
        lineEnd: 3
      })
    );
    expect(result.results[0].jumpTarget.start).toBeLessThan(result.results[0].jumpTarget.end);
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
    expect(result.results[0].explanation).toBe('Command phrase match');
  });

  test('recovers minor typos with fuzzy candidate generation', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        alpha: {
          path: 'notes/project-alpha.md',
          title: 'Project Alpha',
          plainContent: 'This note tracks deadlines.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['project', 'alpha'],
            titleExactTerms: ['project', 'alpha'],
            bodyTerms: ['this', 'note', 'tracks', 'deadlines'],
            headingTerms: [],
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
        title: {
          alpha: ['notes/project-alpha.md']
        },
        body: {
          deadlines: ['notes/project-alpha.md']
        }
      }
    }, {});

    const result = await searchManager.search('alpah deadlins');
    expect(result.results[0].path).toBe('notes/project-alpha.md');
    expect(result.results[0].explanation).toMatch(/Fuzzy/i);
  });

  test('recovers first-character typos when the targeted fuzzy bucket is empty', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        alpha: {
          path: 'notes/project-alpha.md',
          title: 'Project Alpha',
          plainContent: 'This note tracks deadlines.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['project', 'alpha'],
            titleExactTerms: ['project', 'alpha'],
            bodyTerms: ['this', 'note', 'tracks', 'deadlines'],
            headingTerms: [],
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
        title: {
          alpha: ['notes/project-alpha.md']
        },
        body: {
          deadlines: ['notes/project-alpha.md']
        }
      },
      searchPostingsVersion: 1
    }, {});

    const result = await searchManager.search('zlpha deadlins');
    expect(result.results[0].path).toBe('notes/project-alpha.md');
    expect(result.results[0].explanation).toMatch(/Fuzzy/i);
  });

  test('keeps prefix matches instead of dropping them during ranking', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        command: {
          path: 'notes/deploy-command.md',
          title: 'Deploy Metadata Command',
          plainContent: 'Use the deploy metadata command for production.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: ['sf deploy metadata --target-org prod'],
          codeBlocks: [],
          fields: {
            titleTerms: ['deploy', 'metadata', 'command'],
            titleExactTerms: ['deploy', 'metadata', 'command'],
            bodyTerms: ['use', 'the', 'deploy', 'metadata', 'command', 'for', 'production'],
            headingTerms: [],
            tagTerms: [],
            linkTerms: [],
            taskTerms: [],
            commandTerms: ['sf', 'deploy', 'metadata', 'target', 'org', 'prod'],
            codeTerms: [],
            identifierTerms: ['sf', 'deploy', 'metadata', '--target-org', 'prod']
          }
        }
      },
      searchPostings: {
        title: {
          deploy: ['notes/deploy-command.md'],
          metadata: ['notes/deploy-command.md'],
          command: ['notes/deploy-command.md']
        },
        command: {
          deploy: ['notes/deploy-command.md'],
          metadata: ['notes/deploy-command.md']
        },
        identifier: {
          '--target-org': ['notes/deploy-command.md']
        }
      }
    }, {});

    const result = await searchManager.search('depl meta');
    expect(result.results).toHaveLength(1);
    expect(result.results[0].path).toBe('notes/deploy-command.md');
    expect(result.results[0].explanation).toMatch(/Prefix (title|command) match/i);
  });

  test('ranks exact title phrases ahead of prefix-only title matches', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        exact: {
          path: 'notes/deploy-metadata.md',
          title: 'Deploy Metadata',
          plainContent: 'Exact command reference.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['deploy', 'metadata'],
            titleExactTerms: ['deploy', 'metadata'],
            bodyTerms: ['exact', 'command', 'reference'],
            headingTerms: [],
            tagTerms: [],
            linkTerms: [],
            taskTerms: [],
            commandTerms: [],
            codeTerms: [],
            identifierTerms: []
          }
        },
        prefix: {
          path: 'notes/deployment-metadata.md',
          title: 'Deployment Metadata Notes',
          plainContent: 'Prefix-style title overlap.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['deployment', 'metadata', 'notes'],
            titleExactTerms: ['deployment', 'metadata', 'notes'],
            bodyTerms: ['prefix', 'style', 'title', 'overlap'],
            headingTerms: [],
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
        title: {
          deploy: ['notes/deploy-metadata.md'],
          deployment: ['notes/deployment-metadata.md'],
          metadata: ['notes/deploy-metadata.md', 'notes/deployment-metadata.md']
        }
      }
    }, {});

    const result = await searchManager.search('deploy metadata');
    expect(result.results).toHaveLength(2);
    expect(result.results[0].path).toBe('notes/deploy-metadata.md');
    expect(result.results[1].path).toBe('notes/deployment-metadata.md');
  });

  test('uses the matched command line for the snippet', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        command: {
          path: 'notes/commands.md',
          title: 'Operations Commands',
          plainContent: 'Two production commands are listed here.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [
            'sf org list --all',
            'sf deploy metadata --target-org prod'
          ],
          codeBlocks: [],
          fields: {
            titleTerms: ['operations', 'commands'],
            titleExactTerms: ['operations', 'commands'],
            bodyTerms: ['two', 'production', 'commands', 'are', 'listed', 'here'],
            headingTerms: [],
            tagTerms: [],
            linkTerms: [],
            taskTerms: [],
            commandTerms: ['sf', 'org', 'list', 'all', 'deploy', 'metadata', 'target', 'org', 'prod'],
            codeTerms: [],
            identifierTerms: ['sf', 'org', 'list', '--all', 'deploy', 'metadata', '--target-org', 'prod']
          }
        }
      },
      searchPostings: {
        command: {
          deploy: ['notes/commands.md'],
          metadata: ['notes/commands.md']
        },
        identifier: {
          '--target-org': ['notes/commands.md']
        }
      }
    }, {});

    const result = await searchManager.search('--target-org');
    expect(result.results[0].snippet).toBe('sf deploy metadata --target-org prod');
  });

  test('uses the matched task line for the snippet', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        runbook: {
          path: 'notes/runbook.md',
          title: 'Ops Runbook',
          plainContent: 'Checklist for release work.',
          headings: ['Prep'],
          tasks: ['Confirm backup completed', 'Deploy metadata to prod'],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['ops', 'runbook'],
            titleExactTerms: ['ops', 'runbook'],
            bodyTerms: ['checklist', 'for', 'release', 'work'],
            headingTerms: ['prep'],
            tagTerms: [],
            linkTerms: [],
            taskTerms: ['confirm', 'backup', 'completed', 'deploy', 'metadata', 'to', 'prod'],
            commandTerms: [],
            codeTerms: [],
            identifierTerms: []
          }
        }
      },
      searchPostings: {
        task: {
          deploy: ['notes/runbook.md'],
          metadata: ['notes/runbook.md'],
          prod: ['notes/runbook.md']
        }
      }
    }, {});

    const result = await searchManager.search('deploy meta');
    expect(result.results[0].explanation).toBe('Task phrase match');
    expect(result.results[0].snippet).toBe('Deploy metadata to prod');
  });

  test('rebuilds fuzzy buckets after postings change', async () => {
    const indexManager = {
      searchDocuments: {
        alpha: {
          path: 'notes/project-alpha.md',
          title: 'Project Alpha',
          plainContent: 'This note tracks deadlines.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['project', 'alpha'],
            titleExactTerms: ['project', 'alpha'],
            bodyTerms: ['this', 'note', 'tracks', 'deadlines'],
            headingTerms: [],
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
        title: {
          alpha: ['notes/project-alpha.md']
        }
      },
      searchPostingsVersion: 1
    };
    const searchManager = new SearchManager(indexManager, {});

    let result = await searchManager.search('alpah');
    expect(result.results[0].path).toBe('notes/project-alpha.md');

    indexManager.searchDocuments.beta = {
      path: 'notes/project-beta.md',
      title: 'Project Beta',
      plainContent: 'This note tracks deadlines.',
      headings: [],
      tasks: [],
      links: [],
      commandLines: [],
      codeBlocks: [],
      fields: {
        titleTerms: ['project', 'beta'],
        titleExactTerms: ['project', 'beta'],
        bodyTerms: ['this', 'note', 'tracks', 'deadlines'],
        headingTerms: [],
        tagTerms: [],
        linkTerms: [],
        taskTerms: [],
        commandTerms: [],
        codeTerms: [],
        identifierTerms: []
      }
    };
    indexManager.searchPostings.title = {
      beta: ['notes/project-beta.md']
    };
    indexManager.searchPostingsVersion = 2;

    result = await searchManager.search('zeta');
    expect(result.results[0].path).toBe('notes/project-beta.md');
  });

  test('falls back to enrichment aliases when lexical postings have no candidates', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        runbook: {
          slug: 'prod-runbook',
          path: 'notes/prod-runbook.md',
          title: 'Production Runbook',
          plainContent: 'Operational notes for release day.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['production', 'runbook'],
            titleExactTerms: ['production', 'runbook'],
            bodyTerms: ['operational', 'notes', 'for', 'release', 'day'],
            headingTerms: [],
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
      searchEnrichment: {
        'prod-runbook': {
          aliases: ['deployment checklist'],
          keywords: ['release', 'operations'],
          summary: 'Checklist for deployment day.'
        }
      }
    }, {});

    const result = await searchManager.search('deployment checklist');
    expect(result.results).toHaveLength(1);
    expect(result.results[0].path).toBe('notes/prod-runbook.md');
    expect(result.results[0].explanation).toBe('Alias phrase match');
    expect(result.results[0].snippet).toBe('Alias: deployment checklist');
    expect(result.results[0].usedEnrichment).toBe(true);
    expect(result.results[0].noteType).toBe('mixed');
    expect(result.results[0].enrichmentSource).toBe('alias');
  });

  test('uses enrichment to complete a partial lexical match without outranking stronger lexical hits', async () => {
    const searchManager = new SearchManager({
      searchDocuments: {
        enriched: {
          slug: 'release-plan',
          path: 'notes/release-plan.md',
          title: 'Release Plan',
          plainContent: 'This note covers deadlines for the rollout.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['release', 'plan'],
            titleExactTerms: ['release', 'plan'],
            bodyTerms: ['this', 'note', 'covers', 'deadlines', 'for', 'the', 'rollout'],
            headingTerms: [],
            tagTerms: [],
            linkTerms: [],
            taskTerms: [],
            commandTerms: [],
            codeTerms: [],
            identifierTerms: []
          }
        },
        lexical: {
          slug: 'deployment-checklist',
          path: 'notes/deployment-checklist.md',
          title: 'Deployment Checklist',
          plainContent: 'Deployment checklist for release day deadlines.',
          headings: [],
          tasks: [],
          links: [],
          commandLines: [],
          codeBlocks: [],
          fields: {
            titleTerms: ['deployment', 'checklist'],
            titleExactTerms: ['deployment', 'checklist'],
            bodyTerms: ['deployment', 'checklist', 'for', 'release', 'day', 'deadlines'],
            headingTerms: [],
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
        title: {
          deployment: ['notes/deployment-checklist.md'],
          checklist: ['notes/deployment-checklist.md']
        },
        body: {
          deadlines: ['notes/release-plan.md', 'notes/deployment-checklist.md']
        }
      },
      searchEnrichment: {
        'release-plan': {
          aliases: ['deployment checklist'],
          keywords: ['rollout', 'milestones'],
          summary: 'Deadlines and rollout checklist.'
        }
      }
    }, {});

    const result = await searchManager.search('deployment deadlines');
    expect(result.results).toHaveLength(2);
    expect(result.results[0].path).toBe('notes/deployment-checklist.md');
    expect(result.results[1].path).toBe('notes/release-plan.md');
    expect(result.results[1].explanation).toMatch(/with enrichment|Alias|Summary|Keyword/);
    expect(result.results[1].usedEnrichment).toBe(true);
    expect(result.results[1].enrichmentSource).toBe('support');
  });
});
