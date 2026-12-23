const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const NotesService = require('../src/notesService');
const { NotesMcpServer } = require('../src/mcpNotesServer');
const { SearchSynonyms, buildSynonymLookup, parseSynonymGroups } = require('../src/searchSynonyms');

describe('parseSynonymGroups', () => {
  test('reads one group per line and ignores comments and blank lines', () => {
    expect(parseSynonymGroups('\uFEFF# heading\r\n\r\nTicket, Case # note\r\nprod,production, live\n')).toEqual([
      ['ticket', 'case'],
      ['prod', 'production', 'live']
    ]);
  });

  test('drops phrases and groups left with fewer than two words', () => {
    expect(parseSynonymGroups('alone\nticket, support request\nprod, go live, production')).toEqual([
      ['prod', 'production']
    ]);
  });
});

describe('buildSynonymLookup', () => {
  test('adds custom words to a built-in group without chaining unrelated groups', () => {
    const lookup = buildSynonymLookup([['release', 'shipment']]);
    expect(lookup.get('releas').has('rollout')).toBe(true);
    expect(lookup.get('releas').has('shipment')).toBe(true);
    expect(lookup.get('rollout').has('shipment')).toBe(false);
  });
});

describe('stemming and synonym search', () => {
  let base;
  let service;
  let synonymsPath;

  const searchPaths = async query => (await service.search(query)).results.map(result => result.path);

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-synonyms-'));
    synonymsPath = path.join(base, 'data', 'synonyms.txt');
    await fs.mkdir(path.join(base, 'data', 'notes'), { recursive: true });
    service = new NotesService({
      notes_directory: path.join(base, 'data', 'notes'),
      indexes_directory: path.join(base, 'data', 'indexes'),
      attachments_directory: path.join(base, 'data', 'attachments'),
      collection_root: base,
      enable_search_semantics: true
    });
    await service.initialize();
    await service.createNote('Garden', [
      '# Greenhouse',
      '',
      'The invoices for the greenhouse arrived in spring, and two labels were missing from the seedlings.',
      '',
      'We planned the watering rota together and everyone agreed that the tomatoes looked healthy this year.'
    ].join('\n'));
  });

  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
  });

  test.each([
    ['invoicing', 'one-word stemming'],
    ['planning', 'one-word stemming with a doubled consonant'],
    ['absent', 'one-word synonym'],
    ['absent labels', 'synonym next to a literal word'],
    ['bills', 'stemmed synonym']
  ])('finds the note for "%s" (%s)', async (query) => {
    expect(await searchPaths(query)).toEqual(['data/notes/garden.md']);
  });

  test('does not match words that are neither present nor related', async () => {
    expect(await searchPaths('motorcycle')).toEqual([]);
    expect(await searchPaths('absent motorcycle')).toEqual([]);
  });

  test('ranks a literal match above a synonym match', async () => {
    await service.createNote('Kitchen', 'One spoon was absent from the drawer when we counted the cutlery after dinner on Sunday evening.');
    expect(await searchPaths('absent')).toEqual(['data/notes/kitchen.md', 'data/notes/garden.md']);
  });

  test('applies edits to the collection synonyms file at the next search', async () => {
    expect(await searchPaths('glasshouse')).toEqual([]);

    await fs.writeFile(synonymsPath, 'glasshouse, greenhouse\n');
    expect(await searchPaths('glasshouse')).toEqual(['data/notes/garden.md']);

    await fs.writeFile(synonymsPath, 'conservatory, greenhouse\n');
    expect(await searchPaths('glasshouse')).toEqual([]);
    expect(await searchPaths('conservatory')).toEqual(['data/notes/garden.md']);

    await fs.rm(synonymsPath);
    expect(await searchPaths('conservatory')).toEqual([]);
  });

  test('gives the MCP search the same results', async () => {
    const server = new NotesMcpServer({ service });
    const result = await server.callTool('search_notes', { query: 'invoicing' });
    expect(JSON.parse(result.content[0].text).results.map(note => note.path)).toEqual(['data/notes/garden.md']);
  });

  test('keeps searching when the synonyms file cannot be read', async () => {
    const logger = { warn: jest.fn() };
    const synonyms = new SearchSynonyms({ filePath: base, logger });
    await synonyms.refresh();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(synonyms.lookup.get('absent').has('miss')).toBe(true);
  });
});
