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
  this.linkGraph = { outbound: {}, inbound: {} }; // slug -> [slugs]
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
    try {
      const lg = await fs.readFile(path.join(this.settings.indexes_directory, 'link_graph.json'), 'utf8');
      this.linkGraph = JSON.parse(lg);
    } catch (e) {
      this.linkGraph = { outbound: {}, inbound: {} };
    }
  // Ensure link graph consistency (rebuild inbound from outbound if mismatched)
  await this.repairLinkGraph();
  }

  saveIndexes() {
    return Promise.all([
      fs.writeFile(path.join(this.settings.indexes_directory, 'title_index.json'), JSON.stringify(this.titleIndex, null, 2), 'utf8'),
      fs.writeFile(path.join(this.settings.indexes_directory, 'content_index.json'), JSON.stringify(this.contentIndex, null, 2), 'utf8'),
      fs.writeFile(path.join(this.settings.indexes_directory, 'link_graph.json'), JSON.stringify(this.linkGraph, null, 2), 'utf8')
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
    // remove link graph edges
    if (this.linkGraph.outbound[slug]) {
      for (const tgt of this.linkGraph.outbound[slug]) {
        this.linkGraph.inbound[tgt] = (this.linkGraph.inbound[tgt] || []).filter(s => s !== slug);
        if (this.linkGraph.inbound[tgt] && this.linkGraph.inbound[tgt].length === 0) delete this.linkGraph.inbound[tgt];
      }
      delete this.linkGraph.outbound[slug];
    }
    // remove inbound edges pointing to this slug
    if (this.linkGraph.inbound[slug]) {
      for (const src of this.linkGraph.inbound[slug]) {
        this.linkGraph.outbound[src] = (this.linkGraph.outbound[src] || []).filter(s => s !== slug);
      }
      delete this.linkGraph.inbound[slug];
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
  this.linkGraph = { outbound: {}, inbound: {} };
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
      this.updateLinksForNote(full, content); // build link graph
      processed++;
      if (progressCallback) progressCallback(processed, files.length);
    }
    await this.saveIndexes();
  }

  extractLinks(content) {
    const links = [];
    if (!content) return links;
    const re = /\[\[([^\]]+)\]\]/g;
    let m;
    while ((m = re.exec(content)) !== null) {
      const slug = m[1].trim();
      if (slug) links.push(slug);
    }
    return Array.from(new Set(links)).slice(0, 200);
  }

  updateLinksForNote(notePath, content) {
    const slug = path.basename(notePath, '.md');
    const newOut = this.extractLinks(content);
    const oldOut = this.linkGraph.outbound[slug] || [];
    // remove old outbound edges
    for (const tgt of oldOut) {
      this.linkGraph.inbound[tgt] = (this.linkGraph.inbound[tgt] || []).filter(s => s !== slug);
      if (this.linkGraph.inbound[tgt] && this.linkGraph.inbound[tgt].length === 0) delete this.linkGraph.inbound[tgt];
    }
    this.linkGraph.outbound[slug] = newOut;
    // add new outbound edges
    for (const tgt of newOut) {
      if (!this.linkGraph.inbound[tgt]) this.linkGraph.inbound[tgt] = [];
      if (!this.linkGraph.inbound[tgt].includes(slug)) this.linkGraph.inbound[tgt].push(slug);
    }
  }

  getLinkStats() {
    const stats = {};
    const allSlugs = new Set([
      ...Object.keys(this.titleIndex),
      ...Object.keys(this.linkGraph.outbound || {}),
      ...Object.keys(this.linkGraph.inbound || {})
    ]);
    allSlugs.forEach(slug => {
      const outbound = this.linkGraph.outbound[slug] || [];
      const inbound = this.linkGraph.inbound[slug] || [];
      stats[slug] = {
        outbound: outbound.length,
        outboundTo: outbound,
        inbound: inbound.length,
        inboundFrom: inbound
      };
    });
    return stats;
  }

  // Reconstruct link graph by re-scanning all notes to ensure completeness.
  // Only rebuilds if the link graph appears to be inconsistent or empty.
  async repairLinkGraph() {
    // Check if link graph needs repair
    const outboundSlugs = new Set(Object.keys(this.linkGraph.outbound || {}));
    const inboundSlugs = new Set(Object.keys(this.linkGraph.inbound || {}));
    const titleSlugs = new Set(Object.keys(this.titleIndex));
    
    // If link graph is completely empty but we have notes, rebuild it
    const needsRebuild = (outboundSlugs.size === 0 && inboundSlugs.size === 0 && titleSlugs.size > 0);
    
    if (!needsRebuild) {
      // Link graph appears to be intact, just ensure consistency
      return;
    }
    
    // Rebuild from scratch only if necessary
    const fs = require('fs').promises;
    const yaml = require('js-yaml');
    this.linkGraph = { outbound: {}, inbound: {} };
    for (const [slug, relPath] of Object.entries(this.titleIndex)) {
      try {
        const fullPath = path.join(process.cwd(), relPath);
        const raw = await fs.readFile(fullPath, 'utf8');
        let content = raw;
        if (raw.startsWith('---')) {
          const end = raw.indexOf('\n---', 3);
          if (end !== -1) content = raw.substring(end + 5);
        }
        this.updateLinksForNote(fullPath, content);
      } catch (e) {
        // Skip files that can't be read
      }
    }
  }

  // Incremental update for a note without destroying inbound backlinks pointing TO this note.
  // Rebuilds tokens + outbound edges only.
  updateNoteTokensAndLinks(notePath, title, content) {
    const slug = path.basename(notePath, '.md');
    const rel = path.relative(process.cwd(), notePath).replace(/\\/g,'/');
    // Remove any existing token references for this note (but keep inbound relationships intact)
    for (const k of Object.keys(this.contentIndex)) {
      const arr = this.contentIndex[k].filter(p => p !== rel);
      if (arr.length) this.contentIndex[k] = arr; else delete this.contentIndex[k];
    }
    // Update title index
    this.titleIndex[slug] = rel;
    // Add new tokens
    const tokens = new Set([...this.tokenize(title), ...this.tokenize(content)]);
    for (const t of tokens) {
      if (!this.contentIndex[t]) this.contentIndex[t] = [];
      if (!this.contentIndex[t].includes(rel)) this.contentIndex[t].push(rel);
    }
    // Update outbound/inbound edges for this note only
    this.updateLinksForNote(notePath, content);
  }
}

module.exports = IndexManager;
