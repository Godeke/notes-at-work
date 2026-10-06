const { parseSearchFilters, matchesSearchFilters, localDate } = require('../src/searchFilters');
const SearchManager = require('../src/searchManager');
const { buildSearchDocument } = require('../src/searchDocumentBuilder');

test('parses quoted filters and leaves URLs, command flags and quoted literals as text', () => {
  expect(parseSearchFilters('deadline title:"Project Alpha" tag:work task:incomplete')).toEqual({
    text: 'deadline', filters: [
      { name: 'title', value: 'Project Alpha' }, { name: 'tag', value: 'work' }, { name: 'task', value: 'incomplete' }
    ]
  });
  const query = 'https://example.com --target-org "title:literal" C:\\notes';
  expect(parseSearchFilters(query)).toEqual({ text: query, filters: [] });
  expect(parseSearchFilters('exact   spacing').text).toBe('exact   spacing');
});

test.each(['created:2026-02-30', 'updated-after:bad', 'task:unknown', 'tag:', 'title:"unfinished'])('rejects invalid filter %s', query => {
  expect(() => parseSearchFilters(query)).toThrow();
});

test('requires all filters, exact whole tags, actual task state, and inclusive dates', () => {
  const document = { title: 'Project Alpha', tags: ['work', 'team/alpha'],
    taskEntries: [{ checked: false }], createdAt: '2026-10-02', updatedAt: '2026-10-03' };
  expect(matchesSearchFilters(document, parseSearchFilters('title:alpha tag:WORK task:incomplete created:2026-10-02 updated-after:2026-10-03 updated-before:2026-10-03').filters)).toBe(true);
  expect(matchesSearchFilters(document, parseSearchFilters('tag:wor').filters)).toBe(false);
  expect(matchesSearchFilters(document, parseSearchFilters('task:complete').filters)).toBe(false);
  expect(matchesSearchFilters(document, parseSearchFilters('created-before:2026-10-01').filters)).toBe(false);
  expect(localDate('invalid')).toBeNull();
  expect(localDate(new Date(2026, 9, 2, 23, 59))).toBe('2026-10-02');
});

test('supports filter-only and combined ranked search without reading files', async () => {
  const alpha = buildSearchDocument({ notePath: '/notes/alpha.md', collectionRoot: '/', title: 'Project Alpha',
    content: 'Delivery deadline\n- [ ] Action', metadata: { tags: ['work'], created_at: '2026-10-02' } });
  const beta = buildSearchDocument({ notePath: '/notes/beta.md', collectionRoot: '/', title: 'Project Beta',
    content: 'Delivery deadline\n- [x] Done', metadata: { tags: ['home'] } });
  const fileManager = { readNote: jest.fn(() => { throw new Error('No disk reads'); }) };
  const search = new SearchManager({ searchDocuments: { alpha, beta } }, fileManager);
  expect((await search.search('task:incomplete')).results.map(note => note.title)).toEqual(['Project Alpha']);
  expect((await search.search('deadline tag:work')).results.map(note => note.title)).toEqual(['Project Alpha']);
  expect((await search.search('deadline tag:missing')).results).toEqual([]);
  expect((await search.search('created:2026-10-02')).results).toHaveLength(1);
  expect(fileManager.readNote).not.toHaveBeenCalled();
});

test('task filters ignore checkbox examples in fenced code', async () => {
  const document = buildSearchDocument({ notePath: '/notes/example.md', collectionRoot: '/', title: 'Example',
    content: '~~~~md\n- [ ] Not a task\n~~~\n- [x] Still code\n~~~~\n\n```md\n- [ ] Code\n```' });
  const search = new SearchManager({ searchDocuments: { example: document } }, {});
  expect((await search.search('task:any')).results).toEqual([]);
  expect((await search.search('task:none')).results).toHaveLength(1);
});

describe('filter index upgrade', () => {
  const fs = require('fs').promises;
  const os = require('os');
  const path = require('path');
  const IndexManager = require('../src/indexManager');
  let root;
  afterEach(async () => { if (root) await fs.rm(root, { recursive: true, force: true }); });

  test('repairs persisted legacy documents once without modifying note files', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'search-filter-upgrade-'));
    const settings = { collection_root: root, notes_directory: path.join(root, 'notes'), indexes_directory: path.join(root, 'indexes') };
    await fs.mkdir(settings.notes_directory, { recursive: true });
    const file = path.join(settings.notes_directory, 'legacy.md');
    const raw = '---\ntitle: Legacy\ncreated_at: 2026-10-02\nupdated_at: 2026-10-03\ntags: [work]\n---\n- [ ] Action';
    await fs.writeFile(file, raw);
    const original = new IndexManager(settings);
    await original.rebuildIndexes();
    delete original.searchDocuments.legacy.filterSchemaVersion;
    delete original.searchDocuments.legacy.createdAt;
    delete original.searchDocuments.legacy.updatedAt;
    await original.saveIndexes();
    const upgraded = new IndexManager(settings);
    expect((await upgraded.loadIndexes()).repairedSearchIndexes).toBe(true);
    expect(upgraded.searchDocuments.legacy.filterSchemaVersion).toBe(1);
    expect(upgraded.searchDocuments.legacy.createdAt).toBeTruthy();
    expect((await new SearchManager(upgraded, {}).search('tag:work task:incomplete')).results).toHaveLength(1);
    await upgraded.saveIndexes();
    const reopened = new IndexManager(settings);
    expect((await reopened.loadIndexes()).repairedSearchIndexes).toBe(false);
    expect(await fs.readFile(file, 'utf8')).toBe(raw);
  });

  test('metadata-only external changes update search filters despite unchanged body hash', async () => {
    const NotesService = require('../src/notesService');
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'search-filter-metadata-'));
    const service = new NotesService({ collection_root: root, notes_directory: path.join(root, 'notes'),
      indexes_directory: path.join(root, 'indexes'), attachments_directory: path.join(root, 'attachments'),
      history_directory: path.join(root, 'history'), enable_content_hashing: true });
    await service.initialize();
    const note = await service.createNote('Metadata', 'Unchanged body');
    const fullPath = path.join(root, note.path);
    const raw = await fs.readFile(fullPath, 'utf8');
    await fs.writeFile(fullPath, raw.replace(/^---\n/, '---\ntags: [work]\n'));
    expect((await service.handleExternalFileChange(fullPath)).updated).toBe(true);
    expect((await service.search('tag:work')).results).toHaveLength(1);
  });
});
