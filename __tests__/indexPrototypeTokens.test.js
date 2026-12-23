const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const IndexManager = require('../src/indexManager');
const { buildSynonymLookup } = require('../src/searchSynonyms');

describe('Index tokens matching inherited object properties', () => {
  let base;
  let settings;
  let notePath;

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-index-tokens-'));
    settings = {
      collection_root: base,
      notes_directory: path.join(base, 'notes'),
      indexes_directory: path.join(base, 'indexes')
    };
    notePath = path.join(settings.notes_directory, 'sample.md');
    await fs.mkdir(settings.notes_directory);
    await fs.writeFile(notePath, '---\ntitle: Sample\n---\nconstructor constructor');
  });

  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  test('rebuilds and reloads constructor postings without losing or duplicating results', async () => {
    const manager = new IndexManager(settings);
    await manager.rebuildIndexes();
    expect(manager.searchByContent('constructor')).toEqual(['notes/sample.md']);
    expect(manager.searchPostings.body.constructor).toEqual(['notes/sample.md']);

    const restored = new IndexManager(settings);
    await restored.loadIndexes();
    expect(restored.searchByContent('constructor')).toEqual(['notes/sample.md']);
    restored.addToIndex(path.join(settings.notes_directory, 'second.md'), 'Second', 'constructor');
    expect(restored.searchPostings.body.constructor).toEqual(['notes/sample.md', 'notes/second.md']);
  });

  test.each(['fresh', 'disk', 'snapshot'])('can add, remove, and re-add constructor after %s initialization', async (mode) => {
    const manager = new IndexManager(settings);
    if (mode === 'disk') {
      await manager.saveIndexes();
      await manager.loadIndexes();
    } else if (mode === 'snapshot') {
      manager.hydrateState(manager.serializeState());
    }
    expect(manager.searchByContent('constructor')).toEqual([]);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    manager.updateNoteTokensAndLinks(notePath, 'Sample', 'constructor');
    expect(manager.contentIndex.constructor).toEqual(['notes/sample.md']);
    expect(manager.searchPostings.body.constructor).toEqual(['notes/sample.md']);
    manager.updateNoteTokensAndLinks(notePath, 'Sample', 'ordinary');
    expect(manager.searchByContent('constructor')).toEqual([]);
    manager.updateNoteTokensAndLinks(notePath, 'Sample', 'constructor');
    manager.removeFromIndex(notePath);
    expect(manager.searchByContent('constructor')).toEqual([]);
  });

  test('treats prototype property names as ordinary synonym terms', () => {
    expect(buildSynonymLookup().get('constructor')).toBeUndefined();
    const lookup = buildSynonymLookup([['constructor', 'builder']]);
    expect(Array.from(lookup.get('constructor'))).toEqual(['builder']);
  });
});
