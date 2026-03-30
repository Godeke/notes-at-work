const fs = require('fs').promises;
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const SearchIndexStore = require('./searchIndexStore');

class SearchIndexStoreSqlite extends SearchIndexStore {
  constructor(options = {}) {
    super();
    this.options = Object.assign({
      dbPath: path.join(process.cwd(), 'data', 'indexes', 'search_index.sqlite')
    }, options);
  }

  get dbPath() {
    return this.options.dbPath;
  }

  async ensureDirectory() {
    await fs.mkdir(path.dirname(this.dbPath), { recursive: true });
  }

  withDatabase(fn) {
    const db = new DatabaseSync(this.dbPath);
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS search_index_state (
          key TEXT PRIMARY KEY,
          json_value TEXT NOT NULL
        )
      `);
      return fn(db);
    } finally {
      db.close();
    }
  }

  async load() {
    await this.ensureDirectory();

    return this.withDatabase((db) => {
      const rows = db
        .prepare('SELECT key, json_value FROM search_index_state')
        .all();

      const values = rows.reduce((acc, row) => {
        acc[row.key] = JSON.parse(row.json_value);
        return acc;
      }, {});

      return {
        searchDocuments: values.searchDocuments || {},
        searchPostings: values.searchPostings || {},
        searchEnrichment: values.searchEnrichment || {},
        searchChunks: values.searchChunks || {}
      };
    });
  }

  async save(state = {}) {
    await this.ensureDirectory();

    this.withDatabase((db) => {
      const upsert = db.prepare(`
        INSERT INTO search_index_state (key, json_value)
        VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET json_value = excluded.json_value
      `);
      const entries = [
        ['searchDocuments', state.searchDocuments || {}],
        ['searchPostings', state.searchPostings || {}],
        ['searchEnrichment', state.searchEnrichment || {}],
        ['searchChunks', state.searchChunks || {}]
      ];

      db.exec('BEGIN');
      try {
        entries.forEach(([key, value]) => {
          upsert.run(key, JSON.stringify(value || {}));
        });
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    });
  }
}

module.exports = SearchIndexStoreSqlite;
