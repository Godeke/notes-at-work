const path = require('path');
const { buildSearchDocument } = require('../src/searchDocumentBuilder');

describe('searchDocumentBuilder', () => {
  test('extracts headings, tasks, links, command lines, and code metadata', () => {
    const notePath = path.join(process.cwd(), 'tmp-search-docs', 'deploy-runbook.md');
    const document = buildSearchDocument({
      notePath,
      collectionRoot: path.join(process.cwd(), 'tmp-search-docs'),
      title: 'Deploy Runbook',
      metadata: {
        tags: ['ops', 'deploy']
      },
      content: [
        '# Deploy Checklist',
        '',
        '- [ ] verify backup',
        'See [[project-alpha]] before deploy.',
        '$ sf deploy metadata --target-org prod',
        '',
        '```sql',
        'select PolicyProspectGuid from Policy.PolicyProspect;',
        '```'
      ].join('\n')
    });

    expect(document.path).toBe('deploy-runbook.md');
    expect(document.headings).toEqual(['Deploy Checklist']);
    expect(document.tasks).toEqual(['verify backup']);
    expect(document.links).toEqual(['project-alpha']);
    expect(document.commandLines).toEqual(['$ sf deploy metadata --target-org prod']);
    expect(document.codeBlocks).toEqual([
      expect.objectContaining({
        language: 'sql'
      })
    ]);
    expect(document.headingEntries).toEqual([
      expect.objectContaining({
        text: 'Deploy Checklist',
        line: 0
      })
    ]);
    expect(document.taskEntries).toEqual([
      expect.objectContaining({
        text: 'verify backup',
        line: 2
      })
    ]);
    expect(document.linkEntries).toEqual([
      expect.objectContaining({
        slug: 'project-alpha',
        line: 3
      })
    ]);
    expect(document.commandEntries).toEqual([
      expect.objectContaining({
        text: '$ sf deploy metadata --target-org prod',
        line: 4
      })
    ]);
    expect(document.codeBlockEntries).toEqual([
      expect.objectContaining({
        language: 'sql',
        line: 6,
        lineEnd: 8
      })
    ]);
    expect(document.fields.tagTerms).toEqual(expect.arrayContaining(['ops', 'deploy']));
    expect(document.fields.identifierTerms).toEqual(
      expect.arrayContaining(['--target-org', 'policyprospectguid', 'policy.policyprospect'])
    );
  });

  test('classifies code-heavy notes as code', () => {
    const document = buildSearchDocument({
      notePath: path.join(process.cwd(), 'tmp-search-docs', 'query.md'),
      collectionRoot: path.join(process.cwd(), 'tmp-search-docs'),
      title: 'Query',
      content: '```sql\nselect * from Policy.PolicyProspect;\n```'
    });

    expect(document.noteType).toBe('code');
  });

  test('captures body entries for prose sections outside headings and code fences', () => {
    const document = buildSearchDocument({
      notePath: path.join(process.cwd(), 'tmp-search-docs', 'overview.md'),
      collectionRoot: path.join(process.cwd(), 'tmp-search-docs'),
      title: 'Overview',
      content: [
        '# Overview',
        '',
        'The release timeline depends on customer communication.',
        'Keep the rollout schedule visible to support teams.',
        '',
        '```bash',
        'echo hidden from prose body entries',
        '```'
      ].join('\n')
    });

    expect(document.bodyEntries).toEqual([
      expect.objectContaining({
        line: 2,
        lineEnd: 3,
        text: 'The release timeline depends on customer communication.\nKeep the rollout schedule visible to support teams.'
      })
    ]);
  });
});
