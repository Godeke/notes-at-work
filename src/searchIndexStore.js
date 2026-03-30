class SearchIndexStore {
  async load() {
    throw new Error('SearchIndexStore.load must be implemented');
  }

  async save(_state) {
    throw new Error('SearchIndexStore.save must be implemented');
  }
}

module.exports = SearchIndexStore;
