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
    const filePath = path.join(this.indexesDirectory, filename);
    const nextContent = JSON.stringify(value, null, 2);
    try {
      const currentContent = await fs.readFile(filePath, 'utf8');
      if (currentContent === nextContent) return false;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    const tempPath = path.join(
      this.indexesDirectory,
      `.tmp-${filename}-${process.pid || 'pid'}-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );
    try {
      await fs.writeFile(tempPath, nextContent, 'utf8');
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          await fs.rename(tempPath, filePath);
          return true;
        } catch (error) {
          if (!['EPERM', 'EBUSY', 'EACCES'].includes(error?.code) || attempt === 4) {
            throw error;
          }
          await new Promise(resolve => setTimeout(resolve, 75 * (attempt + 1)));
        }
      }
      return true;
    } finally {
      try {
        await fs.unlink(tempPath);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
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
    await this.writeJson('search_documents.json', state.searchDocuments || {});
    await this.writeJson('search_postings.json', state.searchPostings || {});
    await this.writeJson('search_enrichment.json', state.searchEnrichment || {});
    await this.writeJson('search_chunks.json', state.searchChunks || {});
  }
}

module.exports = SearchIndexStoreJson;
