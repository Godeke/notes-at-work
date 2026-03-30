const fs = require('fs').promises;
const path = require('path');
const IndexManager = require('../src/indexManager');
const SearchIndexStoreJson = require('../src/searchIndexStoreJson');
const SearchIndexStoreSqlite = require('../src/searchIndexStoreSqlite');

describe('search index store', () => {
  const base = path.join(process.cwd(), 'tmp-search-index-store');
  const indexes = path.join(base, 'indexes');
  const notes = path.join(base, 'notes');

  beforeEach(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch (e) {}
    await fs.mkdir(indexes, { recursive: true });
    await fs.mkdir(notes, { recursive: true });
  });

  afterAll(async () => {
    try { await fs.rm(base, { recursive: true, force: true }); } catch (e) {}
  });

  test('json store round-trips search state', async () => {
    const store = new SearchIndexStoreJson({ indexesDirectory: indexes });
    const state = {
      searchDocuments: { alpha: { path: 'notes/alpha.md', title: 'Alpha' } },
      searchPostings: { title: { alpha: ['notes/alpha.md'] } },
      searchEnrichment: { alpha: { summary: 'summary' } },
      searchChunks: { alpha: [{ chunkId: 'alpha#1', path: 'notes/alpha.md', text: 'Alpha text' }] }
    };

    await store.save(state);

    await expect(fs.access(path.join(indexes, 'search_documents.json'))).resolves.toBeUndefined();
    await expect(store.load()).resolves.toEqual(state);
  });

  test('sqlite store round-trips search state', async () => {
    const store = new SearchIndexStoreSqlite({
      dbPath: path.join(indexes, 'search_index.sqlite')
    });
    const state = {
      searchDocuments: { alpha: { path: 'notes/alpha.md', title: 'Alpha' } },
      searchPostings: { title: { alpha: ['notes/alpha.md'] } },
      searchEnrichment: { alpha: { summary: 'summary' } },
      searchChunks: { alpha: [{ chunkId: 'alpha#1', path: 'notes/alpha.md', text: 'Alpha text' }] }
    };

    await store.save(state);

    await expect(fs.access(path.join(indexes, 'search_index.sqlite'))).resolves.toBeUndefined();
    await expect(store.load()).resolves.toEqual(state);
  });

  test('index manager can load and save through an injected search store', async () => {
    const store = {
      load: jest.fn(async () => ({
        searchDocuments: {
          alpha: { slug: 'alpha', path: 'notes/alpha.md', title: 'Alpha', fields: {} }
        },
        searchPostings: { title: { alpha: ['notes/alpha.md'] } },
        searchEnrichment: { alpha: { summary: 'stored summary' } },
        searchChunks: { alpha: [{ chunkId: 'alpha#1', path: 'notes/alpha.md', text: 'stored chunk' }] }
      })),
      save: jest.fn(async () => undefined)
    };

    const manager = new IndexManager({
      notes_directory: notes,
      indexes_directory: indexes,
      search_index_store: store
    });

    await manager.loadIndexes();
    expect(store.load).toHaveBeenCalledTimes(1);
    expect(manager.searchDocuments.alpha.title).toBe('Alpha');
    expect(manager.searchEnrichment.alpha.summary).toBe('stored summary');
    expect(manager.searchChunks.alpha[0].chunkId).toBe('alpha#1');

    manager.searchDocuments.beta = { slug: 'beta', path: 'notes/beta.md', title: 'Beta', fields: {} };
    await manager.saveIndexes();

    expect(store.save).toHaveBeenCalledTimes(1);
    expect(store.save).toHaveBeenCalledWith(expect.objectContaining({
      searchDocuments: expect.objectContaining({
        alpha: expect.any(Object),
        beta: expect.any(Object)
      }),
      searchPostings: expect.any(Object),
      searchEnrichment: expect.any(Object),
      searchChunks: expect.any(Object)
    }));
  });

  test('index manager can use sqlite as the configured backend', async () => {
    const manager = new IndexManager({
      notes_directory: notes,
      indexes_directory: indexes,
      search_index_store_backend: 'sqlite'
    });

    manager.hydrateSearchState({
      searchDocuments: { alpha: { slug: 'alpha', path: 'notes/alpha.md', title: 'Alpha', fields: {} } },
      searchPostings: { title: { alpha: ['notes/alpha.md'] } },
      searchEnrichment: { alpha: { summary: 'stored summary' } },
      searchChunks: { alpha: [{ chunkId: 'alpha#1', path: 'notes/alpha.md', text: 'stored chunk' }] }
    });
    await manager.saveIndexes();

    const restored = new IndexManager({
      notes_directory: notes,
      indexes_directory: indexes,
      search_index_store_backend: 'sqlite'
    });
    await restored.loadIndexes();

    expect(restored.searchDocuments.alpha.title).toBe('Alpha');
    expect(restored.searchEnrichment.alpha.summary).toBe('stored summary');
    expect(restored.searchChunks.alpha[0].chunkId).toBe('alpha#1');
  });
});
