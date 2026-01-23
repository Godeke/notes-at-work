const fs = require('fs').promises;
const path = require('path');
const yaml = require('js-yaml');

class IndexManager {
  constructor(settings) {
    this.settings = Object.assign({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      collection_root: process.cwd()
    }, settings || {});
    this.titleIndex = {}; // slug -> path
    this.contentIndex = {}; // token -> [paths]
    
    // Fast and reliable backlinks data structures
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
    
    // Load the fast backlinks structures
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
    
    // Ensure fast backlinks consistency (rebuild if empty but we have notes)
    await this.repairFastBacklinks();
    
    // Validate link graph after loading
    const validation = this.validateLinkGraph();
    if (!validation.valid) {
      console.error('INDEX-MANAGER: Link graph validation FAILED after loading indexes');
      console.error('INDEX-MANAGER: Validation errors:', validation.errors);
      console.error('INDEX-MANAGER: Call stack:', new Error().stack);
      console.error('INDEX-MANAGER: Current state - forwardLinks:', JSON.stringify(this.forwardLinks, null, 2));
      console.error('INDEX-MANAGER: Current state - backLinks:', JSON.stringify(this.backLinks, null, 2));
    } else {
      console.log('INDEX-MANAGER: Link graph validation PASSED after loading indexes');
    }
  }

  saveIndexes() {
    // Validate link graph before persisting
    const validation = this.validateLinkGraph();
    if (!validation.valid) {
      console.error('INDEX-MANAGER: Link graph validation FAILED before saving indexes');
      console.error('INDEX-MANAGER: Validation errors:', validation.errors);
      console.error('INDEX-MANAGER: Call stack:', new Error().stack);
      console.error('INDEX-MANAGER: Current state - forwardLinks:', JSON.stringify(this.forwardLinks, null, 2));
      console.error('INDEX-MANAGER: Current state - backLinks:', JSON.stringify(this.backLinks, null, 2));
    } else {
      console.log('INDEX-MANAGER: Link graph validation PASSED before saving indexes');
    }
    
    return Promise.all([
      fs.writeFile(path.join(this.settings.indexes_directory, 'title_index.json'), JSON.stringify(this.titleIndex, null, 2), 'utf8'),
      fs.writeFile(path.join(this.settings.indexes_directory, 'content_index.json'), JSON.stringify(this.contentIndex, null, 2), 'utf8'),
      // Save the fast backlinks structures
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
    this.titleIndex[slug] = path.relative(this.settings.collection_root, notePath).replace(/\\/g, '/');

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
      this.contentIndex[k] = this.contentIndex[k].filter(p => p !== path.relative(this.settings.collection_root, notePath).replace(/\\/g, '/'));
      if (this.contentIndex[k].length === 0) delete this.contentIndex[k];
    }
    
    // Remove from fast backlinks structures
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
    // Initialize fast backlinks structures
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
      this.updateLinksForNote(full, content); // Build fast backlinks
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

  // Fast and reliable backlinks management
  // When saving a page, scan the forward links as compared to the current set of links being saved.
  updateLinksForNote(notePath, content) {
    const pageName = path.basename(notePath, '.md');
    const newForwardLinks = this.extractLinks(content);
    const currentForwardLinks = this.forwardLinks[pageName] || [];
    
    console.log(`INDEX-MANAGER: updateLinksForNote called for ${pageName}`);
    console.log(`INDEX-MANAGER: CALL STACK:`, new Error().stack.split('\n').slice(1, 4).join(' | '));
    console.log(`INDEX-MANAGER: BEFORE - ${pageName} backlinks:`, this.backLinks[pageName]);
    console.log(`INDEX-MANAGER: newForwardLinks:`, newForwardLinks);
    console.log(`INDEX-MANAGER: currentForwardLinks:`, currentForwardLinks);
    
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
    
    console.log(`INDEX-MANAGER: AFTER updateLinksForNote - ${pageName} backlinks:`, this.backLinks[pageName]);
    console.log(`INDEX-MANAGER: AFTER updateLinksForNote - ${pageName} forwardLinks:`, this.forwardLinks[pageName]);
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

  // Reconstruct fast backlinks by re-scanning all notes to ensure completeness.
  // Only rebuilds if the fast backlinks appear to be inconsistent or empty.
  async repairFastBacklinks() {
    // Check if fast backlinks need repair
    const forwardSlugs = new Set(Object.keys(this.forwardLinks || {}));
    const backSlugs = new Set(Object.keys(this.backLinks || {}));
    const titleSlugs = new Set(Object.keys(this.titleIndex));
    
    // If fast backlinks are completely empty but we have notes, rebuild them
    const needsRebuild = (forwardSlugs.size === 0 && backSlugs.size === 0 && titleSlugs.size > 0);
    
    if (!needsRebuild) {
      // Fast backlinks appear to be intact
      return;
    }
    
    // Rebuild from scratch only if necessary
    const fs = require('fs').promises;
    const yaml = require('js-yaml');
    
    this.forwardLinks = {};
    this.backLinks = {};
    
    for (const [slug, relPath] of Object.entries(this.titleIndex)) {
      try {
        const fullPath = path.join(this.settings.collection_root, relPath);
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

  /**
   * Preserve inbound backlinks for a note before updating.
   * This captures the current list of notes that link TO this note.
   * @param {string} slug - The note slug
   * @returns {string[]} Array of slugs that link to this note
   */
  preserveInboundBacklinks(slug) {
    // Return a copy of the current inbound backlinks array
    const inbound = this.backLinks[slug] || [];
    return [...inbound];
  }

  /**
   * Restore inbound backlinks for a note after updating.
   * This ensures that notes linking TO this note are preserved during updates.
   * @param {string} slug - The note slug
   * @param {string[]} preserved - The preserved inbound backlinks array
   */
  restoreInboundBacklinks(slug, preserved) {
    // Restore the preserved inbound backlinks
    if (preserved && preserved.length > 0) {
      this.backLinks[slug] = [...preserved];
    } else if (preserved && preserved.length === 0) {
      // If there were no inbound backlinks, ensure the entry exists but is empty
      this.backLinks[slug] = [];
    }
    // If preserved is null/undefined, don't modify backLinks[slug]
  }

  /**
   * Validate the integrity of the link graph.
   * Checks bidirectional consistency, dangling references, and duplicate entries.
   * @returns {{ valid: boolean, errors: string[] }}
   */
  validateLinkGraph() {
    const errors = [];
    
    // Check 1: Bidirectional consistency (forwardLinks ⟺ backLinks)
    // For all A and B: if B is in forwardLinks[A], then A must be in backLinks[B]
    for (const [sourceSlug, targetSlugs] of Object.entries(this.forwardLinks)) {
      for (const targetSlug of targetSlugs) {
        const backLinksForTarget = this.backLinks[targetSlug] || [];
        if (!backLinksForTarget.includes(sourceSlug)) {
          errors.push(
            `Bidirectional consistency violated: ${sourceSlug} links to ${targetSlug} ` +
            `but ${targetSlug}'s backlinks don't include ${sourceSlug}`
          );
        }
      }
    }
    
    // Check inverse: For all A and B: if A is in backLinks[B], then B must be in forwardLinks[A]
    for (const [targetSlug, sourceSlugs] of Object.entries(this.backLinks)) {
      for (const sourceSlug of sourceSlugs) {
        const forwardLinksForSource = this.forwardLinks[sourceSlug] || [];
        if (!forwardLinksForSource.includes(targetSlug)) {
          errors.push(
            `Bidirectional consistency violated: ${sourceSlug} is in ${targetSlug}'s backlinks ` +
            `but ${targetSlug} is not in ${sourceSlug}'s forwardLinks`
          );
        }
      }
    }
    
    // Check 2: Dangling references (all slugs in link arrays exist in titleIndex)
    const validSlugs = new Set(Object.keys(this.titleIndex));
    
    for (const [sourceSlug, targetSlugs] of Object.entries(this.forwardLinks)) {
      // Check if the source slug exists
      if (!validSlugs.has(sourceSlug)) {
        errors.push(
          `Dangling reference: ${sourceSlug} in forwardLinks but not in titleIndex`
        );
      }
      
      // Check if all target slugs exist
      for (const targetSlug of targetSlugs) {
        if (!validSlugs.has(targetSlug)) {
          errors.push(
            `Dangling reference: ${targetSlug} in forwardLinks[${sourceSlug}] but not in titleIndex`
          );
        }
      }
    }
    
    for (const [targetSlug, sourceSlugs] of Object.entries(this.backLinks)) {
      // Check if the target slug exists
      if (!validSlugs.has(targetSlug)) {
        errors.push(
          `Dangling reference: ${targetSlug} in backLinks but not in titleIndex`
        );
      }
      
      // Check if all source slugs exist
      for (const sourceSlug of sourceSlugs) {
        if (!validSlugs.has(sourceSlug)) {
          errors.push(
            `Dangling reference: ${sourceSlug} in backLinks[${targetSlug}] but not in titleIndex`
          );
        }
      }
    }
    
    // Check 3: Duplicate entries in link arrays
    for (const [slug, targetSlugs] of Object.entries(this.forwardLinks)) {
      const uniqueSlugs = new Set(targetSlugs);
      if (uniqueSlugs.size !== targetSlugs.length) {
        const duplicates = targetSlugs.filter((item, index) => targetSlugs.indexOf(item) !== index);
        errors.push(
          `Duplicate entries in forwardLinks[${slug}]: ${[...new Set(duplicates)].join(', ')}`
        );
      }
    }
    
    for (const [slug, sourceSlugs] of Object.entries(this.backLinks)) {
      const uniqueSlugs = new Set(sourceSlugs);
      if (uniqueSlugs.size !== sourceSlugs.length) {
        const duplicates = sourceSlugs.filter((item, index) => sourceSlugs.indexOf(item) !== index);
        errors.push(
          `Duplicate entries in backLinks[${slug}]: ${[...new Set(duplicates)].join(', ')}`
        );
      }
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }

  // Incremental update for a note without destroying inbound backlinks pointing TO this note.
  // Rebuilds tokens + outbound edges only.
  updateNoteTokensAndLinks(notePath, title, content) {
    const slug = path.basename(notePath, '.md');
    const rel = path.relative(this.settings.collection_root, notePath).replace(/\\/g,'/');
    
    // CRITICAL: Preserve inbound backlinks before updating
    console.log(`INDEX-MANAGER: updateNoteTokensAndLinks called for ${slug}`);
    console.log(`INDEX-MANAGER: BEFORE preserve - ${slug} backlinks:`, this.backLinks[slug]);
    const preservedInbound = this.preserveInboundBacklinks(slug);
    console.log(`INDEX-MANAGER: Preserved inbound backlinks for ${slug}:`, preservedInbound);
    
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
    
    // Update outbound/inbound edges for this note using fast backlinks
    this.updateLinksForNote(notePath, content);
    
    // CRITICAL: Restore inbound backlinks after updating
    console.log(`INDEX-MANAGER: BEFORE restore - ${slug} backlinks:`, this.backLinks[slug]);
    this.restoreInboundBacklinks(slug, preservedInbound);
    console.log(`INDEX-MANAGER: AFTER restore - ${slug} backlinks:`, this.backLinks[slug]);
    console.log(`INDEX-MANAGER: Verification - preserved matches restored:`, 
      JSON.stringify(preservedInbound) === JSON.stringify(this.backLinks[slug]));
    
    // Validate link graph after update
    const validation = this.validateLinkGraph();
    if (!validation.valid) {
      console.error('INDEX-MANAGER: Link graph validation FAILED after updateNoteTokensAndLinks');
      console.error('INDEX-MANAGER: Validation errors:', validation.errors);
      console.error('INDEX-MANAGER: Call stack:', new Error().stack);
      console.error('INDEX-MANAGER: Updated note:', slug);
      console.error('INDEX-MANAGER: Preserved inbound:', preservedInbound);
      console.error('INDEX-MANAGER: Current state - forwardLinks:', JSON.stringify(this.forwardLinks, null, 2));
      console.error('INDEX-MANAGER: Current state - backLinks:', JSON.stringify(this.backLinks, null, 2));
    } else {
      console.log('INDEX-MANAGER: Link graph validation PASSED after updateNoteTokensAndLinks');
    }
  }
}

module.exports = IndexManager;
