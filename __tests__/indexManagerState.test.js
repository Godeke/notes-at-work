const IndexManager = require('../src/indexManager');

describe('IndexManager state snapshots', () => {
  test('serializeState and hydrateState round-trip index data', () => {
    const manager = new IndexManager();
    manager.titleIndex = { alpha: 'data/notes/alpha.md' };
    manager.contentIndex = { project: ['data/notes/alpha.md'] };
    manager.noteTokens = { alpha: ['alpha', 'project'] };
    manager.forwardLinks = { alpha: ['beta'] };
    manager.backLinks = { beta: ['alpha'] };
    manager.taskIndex = {
      alpha: [{ id: 'task-0', line: 0, checked: false, text: 'Test task' }]
    };
    manager.noteFreshness = { alpha: { mtimeMs: 1, size: 2, contentHash: 'abc' } };

    const snapshot = manager.serializeState();

    manager.titleIndex.alpha = 'mutated';
    manager.contentIndex.project.push('data/notes/beta.md');
    manager.noteTokens.alpha.push('mutated');
    manager.forwardLinks.alpha.push('gamma');
    manager.backLinks.beta.push('delta');
    manager.taskIndex.alpha[0].checked = true;
    manager.noteFreshness.alpha.size = 999;

    const restored = new IndexManager();
    restored.hydrateState(snapshot);

    expect(restored.serializeState()).toEqual(snapshot);
  });
});
