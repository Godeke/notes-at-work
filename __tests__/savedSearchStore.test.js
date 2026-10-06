const SavedSearchStore = require('../renderer/savedSearchStore');

function fixture() {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  let nextId = 0;
  return { values, storage, store: new SavedSearchStore(storage, () => String(++nextId)) };
}

test('persists query definitions, edits by id, isolates collections and deletes', () => {
  const { store, storage } = fixture();
  const entry = store.save('alpha', { name: 'Open work', query: 'task:incomplete' });
  store.save('beta', { name: 'Open work', query: 'tag:home' });
  const reopened = new SavedSearchStore(storage);
  expect(reopened.list('alpha')).toEqual([entry]);
  expect(store.save('alpha', { id: entry.id, name: 'Project', query: 'title:alpha' }).id).toBe(entry.id);
  expect(reopened.list('beta')[0].query).toBe('tag:home');
  store.remove('alpha', entry.id);
  expect(reopened.list('alpha')).toEqual([]);
  expect(reopened.list('beta')).toHaveLength(1);
});

test('rejects duplicate names, missing fields and stale edits', () => {
  const { store } = fixture();
  store.save('alpha', { name: 'Project', query: 'title:alpha' });
  expect(() => store.save('alpha', { name: 'project', query: 'other' })).toThrow('already exists');
  expect(() => store.save('alpha', { name: '', query: 'other' })).toThrow('name');
  expect(() => store.save('alpha', { id: 'missing', name: 'Other', query: 'other' })).toThrow('no longer exists');
});

test('preserves corrupted settings and reports storage failures', () => {
  const { store, values } = fixture();
  values.set(store.key, '{}');
  expect(() => store.save('alpha', { name: 'Name', query: 'query' })).toThrow('invalid');
  expect(values.get(store.key)).toBe('{}');
  const failing = new SavedSearchStore({ getItem: () => null, setItem: () => { throw new Error('Storage full'); } });
  expect(() => failing.save('alpha', { name: 'Name', query: 'query' })).toThrow('Storage full');
});
