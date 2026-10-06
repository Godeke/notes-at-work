(function (root) {
  class WorkspaceStore {
    constructor(storage) {
      this.storage = storage;
      this.key = 'notesAtWork.workspace.v1';
    }

    read() {
      const raw = this.storage.getItem(this.key);
      if (!raw) return [];
      const entries = JSON.parse(raw);
      if (!Array.isArray(entries) || entries.some(entry => !entry || typeof entry.collection !== 'string' || typeof entry.path !== 'string' || !entry.position ||
        ['start', 'end', 'scrollTop', 'scrollLeft'].some(field => !Number.isFinite(entry.position[field]) || entry.position[field] < 0))) {
        throw new Error('Workspace settings are invalid. Existing settings were preserved.');
      }
      return entries;
    }

    get(collection, path) {
      return this.read().find(entry => entry.collection === collection && (!path || entry.path === path)) || null;
    }

    save(collection, path, position) {
      if (!collection || !path) return;
      const entries = this.read().filter(entry => entry.collection !== collection || entry.path !== path);
      const normalized = {};
      for (const field of ['start', 'end', 'scrollTop', 'scrollLeft']) {
        normalized[field] = Number.isFinite(position[field]) ? Math.max(0, position[field]) : 0;
      }
      entries.unshift({ collection, path, position: normalized });
      this.storage.setItem(this.key, JSON.stringify(entries.slice(0, 500)));
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = WorkspaceStore;
  else root.WorkspaceStore = WorkspaceStore;
})(typeof window !== 'undefined' ? window : globalThis);
