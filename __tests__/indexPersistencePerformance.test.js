const IndexManager = require('../src/indexManager');

describe('IndexManager persistence scheduling', () => {
  test('persists independent index partitions concurrently', async () => {
    const manager = new IndexManager({
      search_index_store: { save: jest.fn(async () => undefined) }
    });
    let active = 0;
    let maxActive = 0;
    manager.writeJsonIfChanged = jest.fn(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active -= 1;
    });

    await manager.saveIndexes();

    expect(maxActive).toBeGreaterThan(1);
    expect(manager.writeJsonIfChanged).toHaveBeenCalledTimes(7);
  });
});
