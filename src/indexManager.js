const fs = require('fs').promises;
const path = require('path');
const yaml = require('js-yaml');

class IndexManager {
  constructor(settings) {
    this.settings = Object.assign({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes')
    }, settings || {});
    this.titleIndex = {}; // slug -> path
    this.contentIndex = {}; // token -> [paths]
  }

  async ensureDirs() {
    await fs.mkdir(this.settings.indexes_directory, { recursive: true });
    await fs.mkdir(this.settings.notes_directory, { recursive: true });
  }

  async loadIndexes() {
    await this.ensureDirs();
    try {
      const tit = await fs.readFile(path.join(this.settings.indexes_directory, 'title_index.json'), 'utf8');
      this.titleIndex = JSON.parse(tit);
    } catch (e) {
      this.titleIndex = {};
    }
    try {
      const cit = await fs.readFile(path.join(this.settings.indexes_directory, 'content_index.json'), 'utf8');
      this.contentIndex = JSON.parse(cit);
    } catch (e) {
      this.contentIndex = {};
    }
  }

  saveIndexes() {
    return Promise.all([
      fs.writeFile(path.join(this.settings.indexes_directory, 'title_index.json'), JSON.stringify(this.titleIndex, null, 2), 'utf8'),
      fs.writeFile(path.join(this.settings.indexes_directory, 'content_index.json'), JSON.stringify(this.contentIndex, null, 2), 'utf8')
    ]);
  }

  tokenize(text) {
    return (text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 500); // limit
  }

  addToIndex(notePath, title, content) {
    const slug = path.basename(notePath, '.md');
    this.titleIndex[slug] = path.relative(process.cwd(), notePath).replace(/\\/g, '/');

    const tokens = new Set([...this.tokenize(title), ...this.tokenize(content)]);
    for (const t of tokens) {
      if (!this.contentIndex[t]) this.contentIndex[t] = [];
      if (!this.contentIndex[t].includes(this.titleIndex[slug])) this.contentIndex[t].push(this.titleIndex[slug]);
    }
  }

  removeFromIndex(notePath) {
    const slug = path.basename(notePath, '.md');
    delete this.titleIndex[slug];
    for (const k of Object.keys(this.contentIndex)) {
      this.contentIndex[k] = this.contentIndex[k].filter(p => p !== path.relative(process.cwd(), notePath).replace(/\\/g, '/'));
      if (this.contentIndex[k].length === 0) delete this.contentIndex[k];
    }
  }

  searchByTitle(query) {
    const q = query.toLowerCase();
    return Object.entries(this.titleIndex)
      .filter(([slug, p]) => slug.includes(q) || (p && p.toLowerCase().includes(q)))
      .map(([slug, p]) => p);
  }

  searchByContent(query) {
    const q = query.toLowerCase();
    const direct = this.contentIndex[q] || [];
    // partial matches
    const partial = Object.keys(this.contentIndex)
      .filter(k => k.includes(q))
      .flatMap(k => this.contentIndex[k]);
    return Array.from(new Set([...direct, ...partial]));
  }

  async rebuildIndexes(progressCallback) {
    await this.ensureDirs();
    this.titleIndex = {};
    this.contentIndex = {};
    const files = await fs.readdir(this.settings.notes_directory);
    let processed = 0;
    for (const f of files) {
      if (!f.endsWith('.md')) continue;
      const full = path.join(this.settings.notes_directory, f);
      const raw = await fs.readFile(full, 'utf8');
      let title = path.basename(f, '.md');
      let content = raw;
      if (raw.startsWith('---')) {
        const end = raw.indexOf('\n---', 3);
        if (end !== -1) {
          const yamlText = raw.substring(3, end + 1);
          try {
            const m = yaml.load(yamlText) || {};
            if (m.title) title = m.title;
          } catch (e) {}
          content = raw.substring(end + 5);
        }
      }
      this.addToIndex(full, title, content);
      processed++;
      if (progressCallback) progressCallback(processed, files.length);
    }
    await this.saveIndexes();
  }
}

module.exports = IndexManager;
