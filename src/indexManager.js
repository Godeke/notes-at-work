const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const yaml = require('js-yaml');
const { buildSearchDocument } = require('./searchDocumentBuilder');
const { buildSearchChunks } = require('./searchChunkBuilder');
const SearchIndexStoreJson = require('./searchIndexStoreJson');
const SearchIndexStoreSqlite = require('./searchIndexStoreSqlite');

class IndexManager {
  constructor(settings) {
    this.settings = Object.assign({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      collection_root: process.cwd(),
      enable_content_hashing: false,
      search_index_store: null,
      search_index_store_backend: 'json'
    }, settings || {});
    this.searchIndexStore = this.settings.search_index_store || this.createSearchIndexStore();
    this.titleIndex = {}; // slug -> path
    this.contentIndex = Object.create(null); // token -> [paths]
    this.noteTokens = {}; // slug -> array of tokens contributed by that note
    this.searchDocuments = {}; // slug -> structured search document
    this.searchPostings = {}; // field -> token -> [paths]
    this.searchPostingsVersion = 0;
    this.searchStateVersion = 0;
    this.searchEnrichment = {}; // slug -> optional background-produced metadata
    this.searchChunks = {}; // slug -> chunk metadata for optional semantic retrieval
    
    // Fast and reliable backlinks data structures
    this.forwardLinks = {}; // page_name -> array of forward linked page names
    this.backLinks = {}; // page_name -> array of names of pages that link to it
    this.taskIndex = {}; // page_name -> array of markdown task metadata
    this.noteFreshness = {}; // slug -> { mtimeMs, size, contentHash? }
    this.enableVerbosePersistenceLogging = Boolean(this.settings.enable_verbose_persistence_logging);
  }

  serializeState() {
    return JSON.parse(JSON.stringify({
      titleIndex: this.titleIndex,
      contentIndex: this.contentIndex,
      noteTokens: this.noteTokens,
      searchDocuments: this.searchDocuments,
      searchPostings: this.searchPostings,
      searchPostingsVersion: this.searchPostingsVersion,
      searchStateVersion: this.searchStateVersion,
      searchEnrichment: this.searchEnrichment,
      searchChunks: this.searchChunks,
      forwardLinks: this.forwardLinks,
      backLinks: this.backLinks,
      taskIndex: this.taskIndex,
      noteFreshness: this.noteFreshness
    }));
  }

  hydrateState(state = {}) {
    const cloned = JSON.parse(JSON.stringify(state || {}));
    this.titleIndex = cloned.titleIndex || {};
    this.contentIndex = Object.assign(Object.create(null), cloned.contentIndex);
    this.noteTokens = cloned.noteTokens || {};
    this.searchDocuments = cloned.searchDocuments || {};
    this.searchPostings = this.normalizeSearchPostings(cloned.searchPostings);
    this.forwardLinks = cloned.forwardLinks || {};
    this.backLinks = cloned.backLinks || {};
    this.taskIndex = cloned.taskIndex || {};
    this.noteFreshness = cloned.noteFreshness || {};
    this.searchPostingsVersion = Number(cloned.searchPostingsVersion || 0);
    this.searchStateVersion = Number(cloned.searchStateVersion || 0);
    this.searchEnrichment = cloned.searchEnrichment || {};
    this.searchChunks = cloned.searchChunks || {};
  }

  getSearchState() {
    return {
      searchDocuments: this.searchDocuments,
      searchPostings: this.searchPostings,
      searchEnrichment: this.searchEnrichment,
      searchChunks: this.searchChunks
    };
  }

  normalizeSearchPostings(postings = {}) {
    // Note terms can match Object.prototype names such as constructor.
    return Object.fromEntries(Object.entries(postings || {}).map(([field, terms]) => [
      field, Object.assign(Object.create(null), terms)
    ]));
  }

  hydrateSearchState(state = {}) {
    this.searchDocuments = state.searchDocuments || {};
    this.searchPostings = this.normalizeSearchPostings(state.searchPostings);
    this.searchEnrichment = state.searchEnrichment || {};
    this.searchChunks = state.searchChunks || {};
    this.bumpSearchStateVersion();
  }

  createSearchIndexStore() {
    if (this.settings.search_index_store_backend === 'sqlite') {
      return new SearchIndexStoreSqlite({
        dbPath: path.join(this.settings.indexes_directory, 'search_index.sqlite')
      });
    }

    return new SearchIndexStoreJson({
      indexesDirectory: this.settings.indexes_directory
    });
  }

  bumpSearchPostingsVersion() {
    this.searchPostingsVersion += 1;
  }

  bumpSearchStateVersion() {
    this.searchStateVersion += 1;
  }

  async ensureDirs() {
    await fs.mkdir(this.settings.indexes_directory, { recursive: true });
    await fs.mkdir(this.settings.notes_directory, { recursive: true });
  }

  isRetryableWriteError(error) {
    return ['EPERM', 'EBUSY', 'EACCES'].includes(error?.code);
  }

  async delay(ms) {
    await new Promise(resolve => setTimeout(resolve, ms));
  }

  async writeFileIfChanged(filePath, content) {
    const nextContent = String(content || '');
    try {
      const currentContent = await fs.readFile(filePath, 'utf8');
      if (currentContent === nextContent) {
        return false;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    const tempPath = path.join(
      dir,
      `.tmp-${path.basename(filePath)}-${process.pid || 'pid'}-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );

    try {
      await fs.writeFile(tempPath, nextContent, 'utf8');
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          await fs.rename(tempPath, filePath);
          return true;
        } catch (error) {
          if (!this.isRetryableWriteError(error) || attempt === 4) {
            throw error;
          }
          await this.delay(75 * (attempt + 1));
        }
      }
      return true;
    } finally {
      try {
        await fs.unlink(tempPath);
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }
    }
  }

  async writeJsonIfChanged(filename, value) {
    return this.writeFileIfChanged(
      path.join(this.settings.indexes_directory, filename),
      JSON.stringify(value, null, 2)
    );
  }

  async listMarkdownFiles(rootDir = this.settings.notes_directory) {
    const entries = await fs.readdir(rootDir, { withFileTypes: true });
    const files = [];

    for (const entry of entries) {
      const fullPath = path.join(rootDir, entry.name);
      if (entry.isDirectory()) {
        files.push(...await this.listMarkdownFiles(fullPath));
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        files.push(fullPath);
      }
    }

    return files;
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
      this.contentIndex = Object.assign(Object.create(null), JSON.parse(cit));
    } catch (e) {
      this.contentIndex = Object.create(null);
    }
    try {
      const nti = await fs.readFile(path.join(this.settings.indexes_directory, 'note_tokens.json'), 'utf8');
      this.noteTokens = JSON.parse(nti);
    } catch (e) {
      this.noteTokens = {};
    }
    this.hydrateSearchState(await this.searchIndexStore.load());
    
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
    try {
      const ti = await fs.readFile(path.join(this.settings.indexes_directory, 'task_index.json'), 'utf8');
      this.taskIndex = JSON.parse(ti);
    } catch (e) {
      this.taskIndex = {};
    }
    try {
      const nf = await fs.readFile(path.join(this.settings.indexes_directory, 'note_freshness.json'), 'utf8');
      this.noteFreshness = JSON.parse(nf);
    } catch (e) {
      this.noteFreshness = {};
    }
    
    // Ensure fast backlinks consistency (rebuild if empty but we have notes)
    const repairedFastBacklinks = await this.repairFastBacklinks();
    const repairedSearchIndexes = await this.repairSearchIndexes();
    this.bumpSearchPostingsVersion();

    return {
      repairedFastBacklinks,
      repairedSearchIndexes
    };
  }

  async saveIndexes() {
    if (this.enableVerbosePersistenceLogging) {
      console.log(`INDEX-MANAGER: saveIndexes start`);
    }
    
    await Promise.all([
      this.writeJsonIfChanged('title_index.json', this.titleIndex),
      this.writeJsonIfChanged('content_index.json', this.contentIndex),
      this.writeJsonIfChanged('note_tokens.json', this.noteTokens),
      this.searchIndexStore.save(this.getSearchState()),
      this.writeJsonIfChanged('forward_links.json', this.forwardLinks),
      this.writeJsonIfChanged('back_links.json', this.backLinks),
      this.writeJsonIfChanged('task_index.json', this.taskIndex),
      this.writeJsonIfChanged('note_freshness.json', this.noteFreshness)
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

  createContentHash(title, content) {
    return crypto
      .createHash('sha1')
      .update(JSON.stringify({ title: title || '', content: content || '' }), 'utf8')
      .digest('hex');
  }

  normalizeFreshness(stat, contentHash) {
    if (!stat) return null;
    const freshness = {
      mtimeMs: Number(stat.mtimeMs),
      size: Number(stat.size)
    };
    if (contentHash) freshness.contentHash = contentHash;
    return freshness;
  }

  setNoteFreshness(notePath, stat, title, content) {
    const slug = path.basename(notePath, '.md');
    const contentHash = this.settings.enable_content_hashing
      ? this.createContentHash(title, content)
      : undefined;
    this.noteFreshness[slug] = this.normalizeFreshness(stat, contentHash);
    return this.noteFreshness[slug];
  }

  getNoteFreshness(notePath) {
    const slug = path.basename(notePath, '.md');
    return this.noteFreshness[slug] || null;
  }

  sameFreshness(previous, next) {
    if (!previous || !next) return false;
    if (previous.mtimeMs !== next.mtimeMs) return false;
    if (previous.size !== next.size) return false;
    if (this.settings.enable_content_hashing) {
      return previous.contentHash === next.contentHash;
    }
    return true;
  }

  sameContentHash(previous, next) {
    if (!this.settings.enable_content_hashing) return false;
    if (!previous || !next) return false;
    if (!previous.contentHash || !next.contentHash) return false;
    return previous.contentHash === next.contentHash;
  }

  getSearchDocument(notePath) {
    const slug = path.basename(notePath, '.md');
    return this.searchDocuments[slug] || null;
  }

  getSearchEnrichment(notePathOrSlug) {
    const slug = String(notePathOrSlug || '').endsWith('.md')
      ? path.basename(notePathOrSlug, '.md')
      : String(notePathOrSlug || '');
    return this.searchEnrichment[slug] || null;
  }

  removeSearchDocument(notePathOrSlug) {
    const slug = String(notePathOrSlug || '').endsWith('.md')
      ? path.basename(notePathOrSlug, '.md')
      : String(notePathOrSlug || '');
    const existing = this.searchDocuments[slug];
    if (!existing) return;

    const relPath = existing.path;
    for (const [field, postings] of Object.entries(this.searchPostings)) {
      for (const token of Object.keys(postings || {})) {
        const nextPaths = (postings[token] || []).filter(candidate => candidate !== relPath);
        if (nextPaths.length > 0) {
          postings[token] = nextPaths;
        } else {
          delete postings[token];
        }
      }
      if (Object.keys(postings || {}).length === 0) {
        delete this.searchPostings[field];
      }
    }

    delete this.searchDocuments[slug];
    delete this.searchEnrichment[slug];
    delete this.searchChunks[slug];
    this.bumpSearchPostingsVersion();
    this.bumpSearchStateVersion();
  }

  applySearchEnrichment(notePathOrSlug, enrichment) {
    const slug = String(notePathOrSlug || '').endsWith('.md')
      ? path.basename(notePathOrSlug, '.md')
      : String(notePathOrSlug || '');
    if (!slug) return;
    this.searchEnrichment[slug] = {
      ...(this.searchEnrichment[slug] || {}),
      ...(enrichment || {})
    };
    this.bumpSearchStateVersion();
  }

  upsertSearchDocument(notePath, title, content, metadata = {}, stat = null) {
    const slug = path.basename(notePath, '.md');
    this.removeSearchDocument(slug);

    const document = buildSearchDocument({
      notePath,
      collectionRoot: this.settings.collection_root,
      title,
      content,
      metadata,
      links: this.extractLinks(content),
      tasks: this.extractTasks(content)
    });

    this.searchDocuments[slug] = document;
    const relPath = document.path;
    this.searchChunks[slug] = buildSearchChunks({
      slug,
      path: relPath,
      title: document.title,
      content,
      noteType: document.noteType || 'mixed'
    });

    const fieldMap = {
      title: document.fields.titleTerms,
      titleExact: document.fields.titleExactTerms,
      body: document.fields.bodyTerms,
      heading: document.fields.headingTerms,
      tag: document.fields.tagTerms,
      link: document.fields.linkTerms,
      task: document.fields.taskTerms,
      command: document.fields.commandTerms,
      code: document.fields.codeTerms,
      identifier: document.fields.identifierTerms
    };

    for (const [field, terms] of Object.entries(fieldMap)) {
      if (!this.searchPostings[field]) this.searchPostings[field] = Object.create(null);
      for (const term of terms || []) {
        if (!this.searchPostings[field][term]) this.searchPostings[field][term] = [];
        if (!this.searchPostings[field][term].includes(relPath)) {
          this.searchPostings[field][term].push(relPath);
        }
      }
    }

    if (stat) {
      this.setNoteFreshness(notePath, stat, title, content);
    }
    this.bumpSearchPostingsVersion();
    this.bumpSearchStateVersion();
  }

  addToIndex(notePath, title, content, stat = null, metadata = {}) {
    const slug = path.basename(notePath, '.md');
    const relPath = path.relative(this.settings.collection_root, notePath).replace(/\\/g, '/');
    this.titleIndex[slug] = relPath;

    const tokens = new Set([...this.tokenize(title), ...this.tokenize(content)]);
    this.noteTokens[slug] = Array.from(tokens).sort();
    for (const t of tokens) {
      if (!this.contentIndex[t]) this.contentIndex[t] = [];
      if (!this.contentIndex[t].includes(relPath)) this.contentIndex[t].push(relPath);
    }
    if (stat) {
      this.setNoteFreshness(notePath, stat, title, content);
    }
    this.upsertSearchDocument(notePath, title, content, metadata, stat);
  }

  removeFromIndex(notePath) {
    const slug = path.basename(notePath, '.md');
    const relPath = path.relative(this.settings.collection_root, notePath).replace(/\\/g, '/');
    const existingTokens = this.noteTokens[slug];

    delete this.titleIndex[slug];
    delete this.taskIndex[slug];
    if (Array.isArray(existingTokens) && existingTokens.length > 0) {
      for (const token of existingTokens) {
        if (!this.contentIndex[token]) continue;
        this.contentIndex[token] = this.contentIndex[token].filter(p => p !== relPath);
        if (this.contentIndex[token].length === 0) delete this.contentIndex[token];
      }
    } else {
      for (const k of Object.keys(this.contentIndex)) {
        this.contentIndex[k] = this.contentIndex[k].filter(p => p !== relPath);
        if (this.contentIndex[k].length === 0) delete this.contentIndex[k];
      }
    }
    delete this.noteTokens[slug];
    delete this.noteFreshness[slug];
    this.removeSearchDocument(slug);
    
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
    this.contentIndex = Object.create(null);
    this.noteTokens = {};
    this.searchDocuments = {};
    this.searchPostings = {};
    this.searchEnrichment = {};
    this.searchChunks = {};
    this.bumpSearchStateVersion();
    // Initialize fast backlinks structures
    this.forwardLinks = {};
    this.backLinks = {};
    this.taskIndex = {};
    this.noteFreshness = {};
    
    const files = await this.listMarkdownFiles(this.settings.notes_directory);
    let processed = 0;
    for (const f of files) {
      const full = f;
      const stat = await fs.stat(full);
      const raw = await fs.readFile(full, 'utf8');
      let title = path.basename(full, '.md');
      let metadata = {};
      let content = raw;
      if (raw.startsWith('---')) {
        const end = raw.indexOf('\n---', 3);
        if (end !== -1) {
          const yamlText = raw.substring(3, end + 1);
          try {
            metadata = yaml.load(yamlText) || {};
            if (metadata.title) title = metadata.title;
          } catch (e) {}
          content = raw.substring(end + 5);
        }
      }
      this.addToIndex(full, title, content, stat, metadata);
      this.updateLinksForNote(full, content); // Build fast backlinks
      this.updateTasksForNote(full, content);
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

  extractTasks(content) {
    const tasks = [];
    if (!content) return tasks;

    const lines = content.split(/\r?\n/);
    const taskPattern = /^(\s*)([-*+]|\d+\.)\s+\[( |x|X)\]\s+(.*)$/;

    lines.forEach((line, index) => {
      const match = line.match(taskPattern);
      if (!match) return;

      tasks.push({
        id: `task-${index}`,
        line: index,
        checked: match[3].toLowerCase() === 'x',
        text: match[4],
        marker: match[2],
        indent: match[1].length
      });
    });

    return tasks;
  }

  updateTasksForNote(notePath, content) {
    const slug = path.basename(notePath, '.md');
    const tasks = this.extractTasks(content);
    if (tasks.length > 0) {
      this.taskIndex[slug] = tasks;
    } else {
      delete this.taskIndex[slug];
    }
  }

  getIncompleteTasks() {
    const grouped = [];
    const slugs = Object.keys(this.taskIndex).sort((a, b) => a.localeCompare(b));

    slugs.forEach(slug => {
      const relPath = this.titleIndex[slug];
      if (!relPath) return;

      const tasks = (this.taskIndex[slug] || []).filter(task => !task.checked);
      if (!tasks.length) return;

      grouped.push({
        slug,
        path: relPath,
        tasks: tasks.map(task => ({
          id: task.id,
          line: task.line,
          text: task.text,
          marker: task.marker,
          indent: task.indent
        }))
      });
    });

    return grouped;
  }

  updateTaskState(notePath, taskLine, checked) {
    const slug = path.basename(notePath, '.md');
    const tasks = this.taskIndex[slug] || [];
    const task = tasks.find(entry => entry.line === taskLine);
    if (!task) return false;
    task.checked = !!checked;
    return true;
  }

  // Fast and reliable backlinks management
  // When saving a page, scan the forward links as compared to the current set of links being saved.
  syncLinksForSource(pageName, content, options = {}) {
    const forcedCurrentTargets = Array.isArray(options.forceCurrentTargets)
      ? options.forceCurrentTargets
      : [];
    const newForwardLinks = this.extractLinks(content);
    const currentForwardLinks = Array.from(
      new Set([...(this.forwardLinks[pageName] || []), ...forcedCurrentTargets])
    );

    if (!this.forwardLinks[pageName]) this.forwardLinks[pageName] = [];
    if (!this.backLinks[pageName]) this.backLinks[pageName] = [];

    for (const removedLink of currentForwardLinks) {
      if (!newForwardLinks.includes(removedLink) && this.backLinks[removedLink]) {
        this.backLinks[removedLink] = this.backLinks[removedLink].filter((p) => p !== pageName);
        if (this.backLinks[removedLink].length === 0) {
          delete this.backLinks[removedLink];
        }
      }
    }

    for (const addedLink of newForwardLinks) {
      if (!this.backLinks[addedLink]) this.backLinks[addedLink] = [];
      if (!this.backLinks[addedLink].includes(pageName)) {
        this.backLinks[addedLink].push(pageName);
      }
    }

    this.forwardLinks[pageName] = newForwardLinks;

    return {
      currentForwardLinks,
      newForwardLinks,
      addedLinks: newForwardLinks.filter((link) => !currentForwardLinks.includes(link)),
      removedLinks: currentForwardLinks.filter((link) => !newForwardLinks.includes(link)),
      unchangedLinks: newForwardLinks.filter((link) => currentForwardLinks.includes(link))
    };
  }

  updateLinksForNote(notePath, content) {
    const pageName = path.basename(notePath, '.md');
    
    // Detailed logging: Entry point with call stack
    console.log(`\n========== INDEX-MANAGER: updateLinksForNote START ==========`);
    console.log(`INDEX-MANAGER: Note: ${pageName}`);
    console.log(`INDEX-MANAGER: Timestamp: ${new Date().toISOString()}`);
    console.log(`INDEX-MANAGER: Call stack:`, new Error().stack.split('\n').slice(1, 5).join('\n  '));
    
    // Detailed logging: Before state
    console.log(`\nINDEX-MANAGER: BEFORE STATE:`);
    console.log(`  - ${pageName} forwardLinks (outbound):`, JSON.stringify(this.forwardLinks[pageName] || []));
    console.log(`  - ${pageName} backLinks (inbound):`, JSON.stringify(this.backLinks[pageName] || []));
    console.log(`  - New forward links from content:`, JSON.stringify(this.extractLinks(content)));

    const {
      newForwardLinks,
      addedLinks,
      removedLinks,
      unchangedLinks
    } = this.syncLinksForSource(pageName, content);
    
    console.log(`\nINDEX-MANAGER: LINK CHANGES:`);
    console.log(`  - Added links: ${addedLinks.length > 0 ? JSON.stringify(addedLinks) : 'none'}`);
    console.log(`  - Removed links: ${removedLinks.length > 0 ? JSON.stringify(removedLinks) : 'none'}`);
    console.log(`  - Unchanged links: ${unchangedLinks.length > 0 ? JSON.stringify(unchangedLinks) : 'none'}`);
    
    // Detailed logging: After state
    console.log(`\nINDEX-MANAGER: AFTER STATE:`);
    console.log(`  - ${pageName} forwardLinks (outbound):`, JSON.stringify(this.forwardLinks[pageName]));
    console.log(`  - ${pageName} backLinks (inbound):`, JSON.stringify(this.backLinks[pageName] || []));
    
    // Log affected target notes (notes that had their backlinks modified)
    const affectedNotes = [...new Set([...addedLinks, ...removedLinks])];
    if (affectedNotes.length > 0) {
      console.log(`\nINDEX-MANAGER: AFFECTED TARGET NOTES:`);
      affectedNotes.forEach(targetNote => {
        console.log(`  - ${targetNote} backLinks:`, JSON.stringify(this.backLinks[targetNote] || []));
      });
    }
    
    console.log(`========== INDEX-MANAGER: updateLinksForNote END ==========\n`);
  }

  // NEW: Remove a page completely from fast backlinks structures
  removePageFromFastBacklinks(pageName) {
    console.log(`\n========== INDEX-MANAGER: removePageFromFastBacklinks START ==========`);
    console.log(`INDEX-MANAGER: Removing page: ${pageName}`);
    console.log(`INDEX-MANAGER: Timestamp: ${new Date().toISOString()}`);
    
    // Log before state
    console.log(`\nINDEX-MANAGER: BEFORE STATE:`);
    console.log(`  - ${pageName} forwardLinks:`, JSON.stringify(this.forwardLinks[pageName] || []));
    console.log(`  - ${pageName} backLinks:`, JSON.stringify(this.backLinks[pageName] || []));
    
    // Remove all forward links from this page
    const forwardLinks = this.forwardLinks[pageName] || [];
    console.log(`\nINDEX-MANAGER: Removing forward links (${forwardLinks.length})...`);
    for (const linkedPage of forwardLinks) {
      if (this.backLinks[linkedPage]) {
        const beforeCount = this.backLinks[linkedPage].length;
        this.backLinks[linkedPage] = this.backLinks[linkedPage].filter(p => p !== pageName);
        const afterCount = this.backLinks[linkedPage].length;
        console.log(`  - Removed ${pageName} from ${linkedPage}'s backLinks (${beforeCount} -> ${afterCount})`);
        if (this.backLinks[linkedPage].length === 0) {
          delete this.backLinks[linkedPage];
          console.log(`  - Deleted empty backLinks entry for ${linkedPage}`);
        }
      }
    }
    delete this.forwardLinks[pageName];
    console.log(`  - Deleted forwardLinks entry for ${pageName}`);
    
    // Remove all backlinks pointing to this page
    const backLinks = this.backLinks[pageName] || [];
    console.log(`\nINDEX-MANAGER: Removing back links (${backLinks.length})...`);
    for (const linkingPage of backLinks) {
      if (this.forwardLinks[linkingPage]) {
        const beforeCount = this.forwardLinks[linkingPage].length;
        this.forwardLinks[linkingPage] = this.forwardLinks[linkingPage].filter(p => p !== pageName);
        const afterCount = this.forwardLinks[linkingPage].length;
        console.log(`  - Removed ${pageName} from ${linkingPage}'s forwardLinks (${beforeCount} -> ${afterCount})`);
      }
    }
    delete this.backLinks[pageName];
    console.log(`  - Deleted backLinks entry for ${pageName}`);
    
    console.log(`========== INDEX-MANAGER: removePageFromFastBacklinks END ==========\n`);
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
      return false;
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

    return true;
  }

  async repairSearchIndexes() {
    const hasDocuments = Object.keys(this.searchDocuments || {}).length > 0;
    const hasPostings = Object.keys(this.searchPostings || {}).length > 0;
    const hasChunks = Object.keys(this.searchChunks || {}).length > 0;
    const hasNotes = Object.keys(this.titleIndex || {}).length > 0;
    const needsFilterUpgrade = Object.values(this.searchDocuments || {})
      .some(document => document.filterSchemaVersion !== 1);

    if (!hasNotes || (hasDocuments && hasPostings && hasChunks && !needsFilterUpgrade)) {
      return false;
    }

    this.searchDocuments = {};
    this.searchPostings = {};
    this.searchChunks = {};

    for (const relPath of Object.values(this.titleIndex)) {
      try {
        const fullPath = path.join(this.settings.collection_root, relPath);
        const raw = await fs.readFile(fullPath, 'utf8');
        let metadata = {};
        let title = path.basename(fullPath, '.md');
        let content = raw;

        if (raw.startsWith('---')) {
          const end = raw.indexOf('\n---', 3);
          if (end !== -1) {
            const yamlText = raw.substring(3, end + 1);
            try {
              metadata = yaml.load(yamlText) || {};
              if (metadata.title) title = metadata.title;
            } catch (e) {}
            content = raw.substring(end + 5);
          }
        }

        this.upsertSearchDocument(fullPath, title, content, metadata);
      } catch (e) {
        // Skip files that can no longer be read.
      }
    }
    this.bumpSearchPostingsVersion();
    return true;
  }

  extractNoteContent(raw) {
    if (!raw || !raw.startsWith('---')) return raw || '';
    const end = raw.indexOf('\n---', 3);
    if (end === -1) return raw;
    return raw.substring(end + 5);
  }

  parseLinkGraphValidationError(error) {
    let match = error.match(/^Bidirectional consistency violated: (.+?) links to (.+?) but .+ backlinks don't include .+$/);
    if (match) {
      return {
        type: 'missing-backlink',
        sourceSlug: match[1],
        targetSlug: match[2]
      };
    }

    match = error.match(/^Bidirectional consistency violated: (.+?) is in (.+?)'s backlinks but .+ is not in .+'s forwardLinks$/);
    if (match) {
      return {
        type: 'missing-forward',
        sourceSlug: match[1],
        targetSlug: match[2]
      };
    }

    match = error.match(/^Duplicate entries in forwardLinks\[(.+?)\]: /);
    if (match) {
      return {
        type: 'duplicate-forward',
        sourceSlug: match[1]
      };
    }

    match = error.match(/^Duplicate entries in backLinks\[(.+?)\]: /);
    if (match) {
      return {
        type: 'duplicate-back',
        targetSlug: match[1]
      };
    }

    match = error.match(/^Dangling reference: (.+?) in forwardLinks but not in titleIndex$/);
    if (match) {
      return {
        type: 'dangling-forward-source',
        sourceSlug: match[1]
      };
    }

    match = error.match(/^Dangling reference: (.+?) in backLinks\[(.+?)\] but not in titleIndex$/);
    if (match) {
      return {
        type: 'dangling-back-source',
        sourceSlug: match[1],
        targetSlug: match[2]
      };
    }

    return null;
  }

  async repairLinkGraphFromValidation(validation = this.validateLinkGraph()) {
    const affectedSources = new Map();
    const duplicateBackTargets = new Set();
    const removedDanglingSources = new Set();

    for (const error of validation.errors || []) {
      const parsed = this.parseLinkGraphValidationError(error);
      if (!parsed) continue;

      if (parsed.type === 'duplicate-back') {
        duplicateBackTargets.add(parsed.targetSlug);
        continue;
      }

      if (parsed.type === 'dangling-forward-source' || parsed.type === 'dangling-back-source') {
        this.removePageFromFastBacklinks(parsed.sourceSlug);
        removedDanglingSources.add(parsed.sourceSlug);
        continue;
      }

      if (!affectedSources.has(parsed.sourceSlug)) {
        affectedSources.set(parsed.sourceSlug, { forceCurrentTargets: new Set() });
      }

      if (parsed.type === 'missing-forward') {
        affectedSources.get(parsed.sourceSlug).forceCurrentTargets.add(parsed.targetSlug);
      }
    }

    duplicateBackTargets.forEach((targetSlug) => {
      if (!Array.isArray(this.backLinks[targetSlug])) return;
      const nextSources = Array.from(
        new Set((this.backLinks[targetSlug] || []).filter((sourceSlug) => this.titleIndex[sourceSlug]))
      );
      if (nextSources.length > 0) {
        this.backLinks[targetSlug] = nextSources;
      } else {
        delete this.backLinks[targetSlug];
      }
    });

    let repairedSources = 0;
    for (const [sourceSlug, options] of affectedSources.entries()) {
      const relPath = this.titleIndex[sourceSlug];
      if (!relPath) {
        this.removePageFromFastBacklinks(sourceSlug);
        removedDanglingSources.add(sourceSlug);
        continue;
      }

      try {
        const fullPath = path.join(this.settings.collection_root, relPath);
        const raw = await fs.readFile(fullPath, 'utf8');
        const content = this.extractNoteContent(raw);
        this.syncLinksForSource(sourceSlug, content, {
          forceCurrentTargets: Array.from(options.forceCurrentTargets)
        });
        repairedSources += 1;
      } catch (error) {
        console.warn(`INDEX-MANAGER: Failed targeted link repair for ${sourceSlug}: ${error.message}`);
      }
    }

    return {
      changed: repairedSources > 0 || duplicateBackTargets.size > 0 || removedDanglingSources.size > 0,
      repairedSources,
      duplicateBackTargets: Array.from(duplicateBackTargets),
      removedDanglingSources: Array.from(removedDanglingSources)
    };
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
   * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
   */
  validateLinkGraph() {
    const errors = [];
    const warnings = [];
    const unresolvedTargets = new Map();
    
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
    // NOTE: Dangling references are warnings, not errors - they represent forward links to notes that don't exist yet
    const validSlugs = new Set(Object.keys(this.titleIndex));
    
    for (const [sourceSlug, targetSlugs] of Object.entries(this.forwardLinks)) {
      // Check if the source slug exists
      if (!validSlugs.has(sourceSlug)) {
        errors.push(
          `Dangling reference: ${sourceSlug} in forwardLinks but not in titleIndex`
        );
      }
      
      // Check if all target slugs exist (warnings only - forward references are allowed)
      for (const targetSlug of targetSlugs) {
        if (!validSlugs.has(targetSlug)) {
          if (!unresolvedTargets.has(targetSlug)) unresolvedTargets.set(targetSlug, new Set());
          unresolvedTargets.get(targetSlug).add(sourceSlug);
        }
      }
    }
    
    for (const [targetSlug, sourceSlugs] of Object.entries(this.backLinks)) {
      // Check if the target slug exists (warnings only - forward references are allowed)
      if (!validSlugs.has(targetSlug)) {
        if (!unresolvedTargets.has(targetSlug)) unresolvedTargets.set(targetSlug, new Set());
        for (const sourceSlug of sourceSlugs) {
          unresolvedTargets.get(targetSlug).add(sourceSlug);
        }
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

    const sortedUnresolvedTargets = Array.from(unresolvedTargets.entries())
      .sort(([a], [b]) => a.localeCompare(b));
    for (const [targetSlug, sourceSlugs] of sortedUnresolvedTargets) {
      const sortedSources = Array.from(sourceSlugs).sort((a, b) => a.localeCompare(b));
      warnings.push(
        `Pending note: ${targetSlug} does not exist yet; referenced from ${sortedSources.length} note(s): ${sortedSources.join(', ')}`
      );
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
      errors,
      warnings
    };
  }

  // Incremental update for a note without destroying inbound backlinks pointing TO this note.
  // Rebuilds tokens + outbound edges only.
  updateNoteTokensAndLinks(notePath, title, content, stat = null, metadata = {}) {
    const slug = path.basename(notePath, '.md');
    const rel = path.relative(this.settings.collection_root, notePath).replace(/\\/g,'/');
    
    // Detailed logging: Entry point with call stack
    console.log(`\n========== INDEX-MANAGER: updateNoteTokensAndLinks START ==========`);
    console.log(`INDEX-MANAGER: Note: ${slug}`);
    console.log(`INDEX-MANAGER: Path: ${rel}`);
    console.log(`INDEX-MANAGER: Timestamp: ${new Date().toISOString()}`);
    console.log(`INDEX-MANAGER: Call stack:`, new Error().stack.split('\n').slice(1, 5).join('\n  '));
    
    // Detailed logging: Before state
    console.log(`\nINDEX-MANAGER: BEFORE STATE:`);
    console.log(`  - ${slug} exists in titleIndex:`, slug in this.titleIndex);
    console.log(`  - ${slug} forwardLinks (outbound):`, JSON.stringify(this.forwardLinks[slug] || []));
    console.log(`  - ${slug} backLinks (inbound):`, JSON.stringify(this.backLinks[slug] || []));
    console.log(`  - Content tokens count:`, this.tokenize(content).length);
    console.log(`  - Title tokens count:`, this.tokenize(title).length);
    
    // CRITICAL: Preserve inbound backlinks before updating
    const preservedInbound = this.preserveInboundBacklinks(slug);
    console.log(`\nINDEX-MANAGER: PRESERVATION:`);
    console.log(`  - Preserved inbound backlinks for ${slug}:`, JSON.stringify(preservedInbound));
    console.log(`  - Preservation count:`, preservedInbound.length);
    
    // Remove any existing token references for this note (but keep inbound relationships intact)
    const previousTokens = new Set(this.noteTokens[slug] || []);
    const nextTokens = new Set([...this.tokenize(title), ...this.tokenize(content)]);

    for (const token of previousTokens) {
      if (nextTokens.has(token)) continue;
      const arr = (this.contentIndex[token] || []).filter(p => p !== rel);
      if (arr.length) this.contentIndex[token] = arr; else delete this.contentIndex[token];
    }
    // Update title index
    this.titleIndex[slug] = rel;
    // Add new tokens
    for (const token of nextTokens) {
      if (!this.contentIndex[token]) this.contentIndex[token] = [];
      if (!this.contentIndex[token].includes(rel)) this.contentIndex[token].push(rel);
    }
    this.noteTokens[slug] = Array.from(nextTokens).sort();
    this.upsertSearchDocument(notePath, title, content, metadata, stat);
    
    // Update outbound/inbound edges for this note using fast backlinks
    console.log(`\nINDEX-MANAGER: Calling updateLinksForNote...`);
    this.updateLinksForNote(notePath, content);
    this.updateTasksForNote(notePath, content);
    if (stat) {
      this.setNoteFreshness(notePath, stat, title, content);
    }
    
    // CRITICAL: Restore inbound backlinks after updating
    console.log(`\nINDEX-MANAGER: RESTORATION:`);
    console.log(`  - ${slug} backLinks before restore:`, JSON.stringify(this.backLinks[slug] || []));
    this.restoreInboundBacklinks(slug, preservedInbound);
    console.log(`  - ${slug} backLinks after restore:`, JSON.stringify(this.backLinks[slug] || []));
    
    // Detailed logging: After state
    console.log(`\nINDEX-MANAGER: AFTER STATE:`);
    console.log(`  - ${slug} forwardLinks (outbound):`, JSON.stringify(this.forwardLinks[slug] || []));
    console.log(`  - ${slug} backLinks (inbound):`, JSON.stringify(this.backLinks[slug] || []));
    console.log(`  - ${slug} tasks:`, JSON.stringify(this.taskIndex[slug] || []));
    console.log(`  - Preserved matches restored:`, JSON.stringify(preservedInbound) === JSON.stringify(this.backLinks[slug]));
    
    // Verify preservation was successful
    if (JSON.stringify(preservedInbound.sort()) !== JSON.stringify((this.backLinks[slug] || []).sort())) {
      console.error(`\nINDEX-MANAGER: WARNING - Inbound backlinks preservation FAILED!`);
      console.error(`  - Expected (preserved):`, JSON.stringify(preservedInbound.sort()));
      console.error(`  - Actual (current):`, JSON.stringify((this.backLinks[slug] || []).sort()));
      console.error(`  - Call stack:`, new Error().stack);
    } else {
      console.log(`\nINDEX-MANAGER: SUCCESS - Inbound backlinks preserved correctly`);
    }
    
    // Validate link graph after update
    const validation = this.validateLinkGraph();
    if (!validation.valid) {
      console.error(`\n========== INDEX-MANAGER: VALIDATION FAILED ==========`);
      console.error(`INDEX-MANAGER: Context: After updateNoteTokensAndLinks`);
      console.error(`INDEX-MANAGER: Updated note: ${slug}`);
      console.error(`INDEX-MANAGER: Timestamp: ${new Date().toISOString()}`);
      console.error(`INDEX-MANAGER: Validation errors:`, validation.errors);
      console.error(`INDEX-MANAGER: Error count: ${validation.errors.length}`);
      validation.errors.forEach((error, index) => {
        console.error(`  ${index + 1}. ${error}`);
      });
      console.error(`\nINDEX-MANAGER: DIAGNOSTIC INFO:`);
      console.error(`  - Preserved inbound:`, JSON.stringify(preservedInbound));
      console.error(`  - Current ${slug} forwardLinks:`, JSON.stringify(this.forwardLinks[slug] || []));
      console.error(`  - Current ${slug} backLinks:`, JSON.stringify(this.backLinks[slug] || []));
      console.error(`\nINDEX-MANAGER: FULL LINK GRAPH STATE:`);
      console.error(`  - All forwardLinks:`, JSON.stringify(this.forwardLinks, null, 2));
      console.error(`  - All backLinks:`, JSON.stringify(this.backLinks, null, 2));
      console.error(`\nINDEX-MANAGER: Call stack:`, new Error().stack);
      console.error(`========== INDEX-MANAGER: VALIDATION FAILED END ==========\n`);
    } else {
      console.log(`\nINDEX-MANAGER: VALIDATION PASSED - Link graph is consistent`);
    }
    if (validation.warnings && validation.warnings.length > 0) {
      console.warn(`\nINDEX-MANAGER: Validation warnings (${validation.warnings.length}):`);
      validation.warnings.forEach((warning, index) => {
        console.warn(`  ${index + 1}. ${warning}`);
      });
    }
    
    console.log(`========== INDEX-MANAGER: updateNoteTokensAndLinks END ==========\n`);
  }
}

module.exports = IndexManager;
