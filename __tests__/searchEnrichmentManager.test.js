const { SearchEnrichmentManager } = require('../src/searchEnrichmentManager');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SearchEnrichmentManager', () => {
  test('drops stale active results when a newer job for the same slug is enqueued', async () => {
    const jobs = [];
    const first = deferred();
    const second = deferred();
    const indexManager = {
      searchDocuments: {
        alpha: {
          title: 'Alpha',
          plainContent: 'updated content'
        }
      },
      createContentHash: (title, content) => `${title}:${content}`,
      applySearchEnrichment: jest.fn()
    };
    const manager = new SearchEnrichmentManager({
      indexManager,
      saveIndexes: jest.fn(async () => {}),
      enabled: true,
      runner: jest.fn((job) => {
        jobs.push(job);
        return jobs.length === 1 ? first.promise : second.promise;
      }),
      logger: { warn: jest.fn() }
    });

    manager.enqueue({
      slug: 'alpha',
      title: 'Alpha',
      content: 'original content',
      contentHash: 'Alpha:original content'
    });
    manager.enqueue({
      slug: 'alpha',
      title: 'Alpha',
      content: 'updated content',
      contentHash: 'Alpha:updated content'
    });

    first.resolve({ summary: 'stale summary' });
    second.resolve({ summary: 'fresh summary' });
    await manager.flush();

    expect(indexManager.applySearchEnrichment).toHaveBeenCalledTimes(1);
    expect(indexManager.applySearchEnrichment).toHaveBeenCalledWith(
      'alpha',
      expect.objectContaining({ summary: 'fresh summary' })
    );
  });

  test('drops results when the note no longer exists', async () => {
    const indexManager = {
      searchDocuments: {},
      createContentHash: jest.fn(),
      applySearchEnrichment: jest.fn()
    };
    const saveIndexes = jest.fn(async () => {});
    const manager = new SearchEnrichmentManager({
      indexManager,
      saveIndexes,
      enabled: true,
      runner: jest.fn(async () => ({ summary: 'missing note' })),
      logger: { warn: jest.fn() }
    });

    manager.enqueue({
      slug: 'alpha',
      title: 'Alpha',
      content: 'content',
      contentHash: 'Alpha:content'
    });

    await manager.flush();

    expect(indexManager.applySearchEnrichment).not.toHaveBeenCalled();
    expect(saveIndexes).not.toHaveBeenCalled();
  });
});
