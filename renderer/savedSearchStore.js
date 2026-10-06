(function (root) {
  class SavedSearchStore {
    constructor(storage, makeId = () => crypto.randomUUID()) {
      this.storage = storage;
      this.makeId = makeId;
      this.key = 'notesAtWork.savedSearches.v1';
    }

    read() {
      const raw = this.storage.getItem(this.key);
      if (!raw) return [];
      const entries = JSON.parse(raw);
      if (!Array.isArray(entries) || entries.some(entry => !entry ||
        ['id', 'collection', 'name', 'query'].some(field => typeof entry[field] !== 'string' || !entry[field].trim()))) {
        throw new Error('Saved search settings are invalid. Existing settings were preserved.');
      }
      return entries;
    }

    list(collection) {
      return this.read().filter(entry => entry.collection === collection)
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    save(collection, { id, name, query }) {
      name = String(name || '').trim();
      query = String(query || '').trim();
      if (!collection || !name || !query) throw new Error('Provide a name and a search query.');
      const entries = this.read();
      const index = id ? entries.findIndex(entry => entry.id === id && entry.collection === collection) : -1;
      if (id && index < 0) throw new Error('This saved search no longer exists.');
      if (entries.some(entry => entry.collection === collection && entry.id !== id && entry.name.toLowerCase() === name.toLowerCase())) {
        throw new Error('A saved search with this name already exists. Edit it or choose another name.');
      }
      const next = { id: id || this.makeId(), collection, name, query };
      if (index >= 0) entries[index] = next;
      else entries.push(next);
      this.storage.setItem(this.key, JSON.stringify(entries));
      return next;
    }

    remove(collection, id) {
      const entries = this.read();
      this.storage.setItem(this.key, JSON.stringify(entries.filter(entry => entry.collection !== collection || entry.id !== id)));
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = SavedSearchStore;
  else root.SavedSearchStore = SavedSearchStore;
})(typeof window !== 'undefined' ? window : globalThis);
