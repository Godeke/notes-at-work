const fs = require('fs').promises;
const path = require('path');
const SearchIndexStore = require('./searchIndexStore');

class SearchIndexStoreJson extends SearchIndexStore {
  constructor(options = {}) {
    super();
    this.options = Object.assign({
      indexesDirectory: path.join(process.cwd(), 'data', 'indexes')
    }, options);
  }

  get indexesDirectory() {
    return this.options.indexesDirectory;
  }

  async ensureDirectory() {
    await fs.mkdir(this.indexesDirectory, { recursive: true });
  }

  async readJson(filename, fallback) {
    try {
      const content = await fs.readFile(path.join(this.indexesDirectory, filename), 'utf8');
      return JSON.parse(content);
    } catch (error) {
      return fallback;
    }
  }

  async writeJson(filename, value) {
    await fs.writeFile(
      path.join(this.indexesDirectory, filename),
      JSON.stringify(value, null, 2),
      'utf8'
    );
  }

  async load() {
    await this.ensureDirectory();
    return {
      searchDocuments: await this.readJson('search_documents.json', {}),
      searchPostings: await this.readJson('search_postings.json', {}),
      searchEnrichment: await this.readJson('search_enrichment.json', {}),
      searchChunks: await this.readJson('search_chunks.json', {})
    };
  }

  async save(state = {}) {
    await this.ensureDirectory();
    await Promise.all([
      this.writeJson('search_documents.json', state.searchDocuments || {}),
      this.writeJson('search_postings.json', state.searchPostings || {}),
      this.writeJson('search_enrichment.json', state.searchEnrichment || {}),
      this.writeJson('search_chunks.json', state.searchChunks || {})
    ]);
  }
}

module.exports = SearchIndexStoreJson;
