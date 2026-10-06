const WorkspaceStore = require('../renderer/workspaceStore');

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
}

test('workspace positions survive reopening and remain collection scoped', () => {
  const local = storage();
  const first = new WorkspaceStore(local);
  first.save('one', 'a.md', { start: 5, end: 8, scrollTop: 100, scrollLeft: 3 });
  first.save('two', 'a.md', { start: 2, end: 2, scrollTop: 0, scrollLeft: 0 });
  first.save('one', 'b.md', { start: 9, end: 9, scrollTop: 40, scrollLeft: 0 });
  const reopened = new WorkspaceStore(local);
  expect(reopened.get('one').path).toBe('b.md');
  expect(reopened.get('one', 'a.md').position).toEqual({ start: 5, end: 8, scrollTop: 100, scrollLeft: 3 });
  expect(reopened.get('two', 'a.md').position.start).toBe(2);
});

test('corrupt workspace settings are preserved and storage failures propagate', () => {
  const local = storage();
  const store = new WorkspaceStore(local);
  local.setItem(store.key, '{broken');
  expect(() => store.save('one', 'a.md', {})).toThrow();
  expect(local.getItem(store.key)).toBe('{broken');
  const blocked = new WorkspaceStore({ getItem: () => null, setItem: () => { throw new Error('full'); } });
  expect(() => blocked.save('one', 'a.md', {})).toThrow('full');
});
