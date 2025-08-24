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
    
    // NEW: Fast and reliable backlinks data structures
    this.forwardLinks = {}; // page_name -> array of forward linked page names
    this.backLinks = {}; // page_name -> array of names of pages that link to it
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
    
    // NEW: Load the new fast backlinks structures
    try {
      const fl = await fs.readFile(path.join(this.settings.indexes_directory, 'forward_links.json'), 'utf8');
      this.forwardLinks = JSON.parse(fl);
    } catch (e) {
      this.forwardLinks = {};
    }
    try {
      const bl = await fs.readFile(path.join(this.settings.indexes_directory, 'back_links.json'), 'utf8');
      this.backLinks = JSON.parse(bl);
    } catch (e) {
      this.backLinks = {};
    }
    
    // Ensure link graph consistency (rebuild inbound from outbound if mismatched)
    await this.repairLinkGraph();
  }

  saveIndexes() {
    return Promise.all([
      fs.writeFile(path.join(this.settings.indexes_directory, 'title_index.json'), JSON.stringify(this.titleIndex, null, 2), 'utf8'),
      fs.writeFile(path.join(this.settings.indexes_directory, 'content_index.json'), JSON.stringify(this.contentIndex, null, 2), 'utf8'),
      fs.writeFile(path.join(this.settings.indexes_directory, 'link_graph.json'), JSON.stringify(this.linkGraph, null, 2), 'utf8'),
      // NEW: Save the new fast backlinks structures
      fs.writeFile(path.join(this.settings.indexes_directory, 'forward_links.json'), JSON.stringify(this.forwardLinks, null, 2), 'utf8'),
      fs.writeFile(path.join(this.settings.indexes_directory, 'back_links.json'), JSON.stringify(this.backLinks, null, 2), 'utf8')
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
    
    // Remove from old link graph system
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
    
    // NEW: Remove from fast backlinks structures
    this.removePageFromFastBacklinks(slug);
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
    // NEW: Initialize fast backlinks structures
    this.forwardLinks = {};
    this.backLinks = {};
    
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
      this.updateLinksForNote(full, content); // build old link graph
      this.updateFastBacklinksForNote(full, content); // NEW: build new fast backlinks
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

  // NEW: Fast and reliable backlinks management
  // When saving a page, scan the forward links as compared to the current set of links being saved.
  updateFastBacklinksForNote(notePath, content) {
    const pageName = path.basename(notePath, '.md');
    const newForwardLinks = this.extractLinks(content);
    const currentForwardLinks = this.forwardLinks[pageName] || [];
    
    // Ensure arrays exist
    if (!this.forwardLinks[pageName]) this.forwardLinks[pageName] = [];
    if (!this.backLinks[pageName]) this.backLinks[pageName] = [];
    
    // Process links that were removed
    for (const removedLink of currentForwardLinks) {
      if (!newForwardLinks.includes(removedLink)) {
        // Link was removed, remove from the appropriate backlinks and then remove from forward links
        if (this.backLinks[removedLink]) {
          this.backLinks[removedLink] = this.backLinks[removedLink].filter(p => p !== pageName);
          if (this.backLinks[removedLink].length === 0) {
            delete this.backLinks[removedLink];
          }
        }
      }
    }
    
    // Process links that were added
    for (const addedLink of newForwardLinks) {
      if (!currentForwardLinks.includes(addedLink)) {
        // Link was added, add to the appropriate backlinks and then add to the forward links
        if (!this.backLinks[addedLink]) this.backLinks[addedLink] = [];
        if (!this.backLinks[addedLink].includes(pageName)) {
          this.backLinks[addedLink].push(pageName);
        }
      }
    }
    
    // Update forward links
    this.forwardLinks[pageName] = newForwardLinks;
  }

  // NEW: Remove a page completely from fast backlinks structures
  removePageFromFastBacklinks(pageName) {
    // Remove all forward links from this page
    const forwardLinks = this.forwardLinks[pageName] || [];
    for (const linkedPage of forwardLinks) {
      if (this.backLinks[linkedPage]) {
        this.backLinks[linkedPage] = this.backLinks[linkedPage].filter(p => p !== pageName);
        if (this.backLinks[linkedPage].length === 0) {
          delete this.backLinks[linkedPage];
        }
      }
    }
    delete this.forwardLinks[pageName];
    
    // Remove all backlinks pointing to this page
    const backLinks = this.backLinks[pageName] || [];
    for (const linkingPage of backLinks) {
      if (this.forwardLinks[linkingPage]) {
        this.forwardLinks[linkingPage] = this.forwardLinks[linkingPage].filter(p => p !== pageName);
      }
    }
    delete this.backLinks[pageName];
  }

  getLinkStats() {
    const stats = {};
    const allSlugs = new Set([
      ...Object.keys(this.titleIndex),
      ...Object.keys(this.linkGraph.outbound || {}),
      ...Object.keys(this.linkGraph.inbound || {}),
      // NEW: Include slugs from fast backlinks structures
      ...Object.keys(this.forwardLinks || {}),
      ...Object.keys(this.backLinks || {})
    ]);
    allSlugs.forEach(slug => {
      const outbound = this.linkGraph.outbound[slug] || [];
      const inbound = this.linkGraph.inbound[slug] || [];
      
      // NEW: Fast backlinks data
      const fastForward = this.forwardLinks[slug] || [];
      const fastBack = this.backLinks[slug] || [];
      
      stats[slug] = {
        // Old system
        outbound: outbound.length,
        outboundTo: outbound,
        inbound: inbound.length,
        inboundFrom: inbound,
        
        // NEW: Fast backlinks system (for comparison and testing)
        fastOutbound: fastForward.length,
        fastOutboundTo: fastForward,
        fastInbound: fastBack.length,
        fastInboundFrom: fastBack
      };
    });
    return stats;
  }

  // NEW: Get link stats using only the fast backlinks system
  getFastLinkStats() {
    const stats = {};
    const allSlugs = new Set([
      ...Object.keys(this.titleIndex),
      ...Object.keys(this.forwardLinks || {}),
      ...Object.keys(this.backLinks || {})
    ]);
    allSlugs.forEach(slug => {
      const forwardLinks = this.forwardLinks[slug] || [];
      const backLinks = this.backLinks[slug] || [];
      
      stats[slug] = {
        outbound: forwardLinks.length,
        outboundTo: forwardLinks,
        inbound: backLinks.length,
        inboundFrom: backLinks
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
    
    // Check if fast backlinks need repair
    const forwardSlugs = new Set(Object.keys(this.forwardLinks || {}));
    const backSlugs = new Set(Object.keys(this.backLinks || {}));
    
    // If link graph is completely empty but we have notes, rebuild it
    const needsRebuild = (outboundSlugs.size === 0 && inboundSlugs.size === 0 && titleSlugs.size > 0);
    const needsFastRebuild = (forwardSlugs.size === 0 && backSlugs.size === 0 && titleSlugs.size > 0);
    
    if (!needsRebuild && !needsFastRebuild) {
      // Both systems appear to be intact, just ensure consistency
      return;
    }
    
    // Rebuild from scratch only if necessary
    const fs = require('fs').promises;
    const yaml = require('js-yaml');
    
    if (needsRebuild) {
      this.linkGraph = { outbound: {}, inbound: {} };
    }
    if (needsFastRebuild) {
      this.forwardLinks = {};
      this.backLinks = {};
    }
    
    for (const [slug, relPath] of Object.entries(this.titleIndex)) {
      try {
        const fullPath = path.join(process.cwd(), relPath);
        const raw = await fs.readFile(fullPath, 'utf8');
        let content = raw;
        if (raw.startsWith('---')) {
          const end = raw.indexOf('\n---', 3);
          if (end !== -1) content = raw.substring(end + 5);
        }
        if (needsRebuild) {
          this.updateLinksForNote(fullPath, content);
        }
        if (needsFastRebuild) {
          this.updateFastBacklinksForNote(fullPath, content);
        }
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
    // Update outbound/inbound edges for this note only (old system)
    this.updateLinksForNote(notePath, content);
    // NEW: Update fast backlinks for this note
    this.updateFastBacklinksForNote(notePath, content);
  }
}

module.exports = IndexManager;
