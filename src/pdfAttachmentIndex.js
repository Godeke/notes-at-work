const fs = require('fs').promises;
const path = require('path');
const { extractPdfInBackground } = require('./pdfExtractionRunner');
const { normalizeTextToTerms } = require('./searchTextUtils');

class PdfAttachmentIndex {
  constructor({ attachmentsDirectory, indexesDirectory, collectionRoot, extract = extractPdfInBackground, onChange = () => {} }) {
    this.attachmentsDirectory = attachmentsDirectory;
    this.collectionRoot = collectionRoot;
    this.indexPath = path.join(indexesDirectory, 'pdf-attachments.json');
    this.extract = extract;
    this.onChange = onChange;
    this.documents = new Map();
    this.pages = new Map();
    this.postings = new Map();
    this.documentPages = new Map();
    this.running = null;
    this.loaded = false;
    this.notes = [];
    this.queued = false;
    this.ocrPreferences = new Set();
  }

  async load() {
    if (this.loaded) return;
    try {
      const data = JSON.parse(await fs.readFile(this.indexPath, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.documents)) throw new Error('Invalid PDF index');
      for (const entry of data.documents) {
        if (typeof entry.path !== 'string' || typeof entry.notePath !== 'string' || !Array.isArray(entry.pages) ||
          entry.pages.some(page => !Number.isInteger(page.page) || page.page < 1 || typeof page.text !== 'string')) throw new Error('Invalid PDF index');
        this.documents.set(entry.path, entry);
        if (entry.ocr) this.ocrPreferences.add(entry.path);
      }
    } catch (error) {
      // This is a generated cache. Invalid/missing data is rebuilt from PDFs.
      this.documents.clear();
    }
    this.loaded = true;
    await this.rebuildPostings();
  }

  refresh(notes) {
    this.notes = notes;
    this.queued = true;
    if (this.running) return this.running;
    this.running = (async () => {
      await this.load();
      do {
        this.queued = false;
        await this.scan(this.notes);
      } while (this.queued);
    })().finally(() => { this.running = null; });
    return this.running;
  }

  async scan(notes) {
    const collectionRoot = await fs.realpath(this.collectionRoot);
    const owners = new Map(notes.map(note => [path.basename(note.path, '.md'), note.path]));
    const found = new Set();
    const files = [];
    const visit = async directory => {
      let entries;
      try { entries = await fs.readdir(directory, { withFileTypes: true }); }
      catch (error) { if (error.code === 'ENOENT') return; throw error; }
      for (const entry of entries) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) await visit(fullPath);
        else if (entry.isFile() && /\.(pdf|png|jpe?g|webp|bmp)$/i.test(entry.name)) files.push(fullPath);
      }
    };
    await visit(this.attachmentsDirectory);
    for (const file of files) {
      const realFile = await fs.realpath(file);
      const withinRoot = path.relative(collectionRoot, realFile);
      if (withinRoot === '..' || withinRoot.startsWith(`..${path.sep}`) || path.isAbsolute(withinRoot)) continue;
      const ownerSlug = path.relative(this.attachmentsDirectory, file).split(path.sep)[0];
      const notePath = owners.get(ownerSlug);
      if (!notePath) continue;
      const relPath = path.relative(this.collectionRoot, file).replace(/\\/g, '/');
      found.add(relPath);
      const stat = await fs.stat(file);
      const signature = `${stat.size}:${stat.mtimeMs}`;
      const existing = this.documents.get(relPath);
      if (existing && existing.signature === signature && existing.notePath === notePath) continue;
      const record = { path: relPath, notePath, name: path.basename(file), signature, status: 'processing', pages: [], ocr: existing?.ocr === true || this.ocrPreferences.has(relPath) || path.extname(file).toLowerCase() !== '.pdf' };
      this.documents.set(relPath, record);
      this.removeDocumentPostings(relPath);
      this.onChange();
      let lastProgressNotification = 0;
      try {
        const result = await this.extract(realFile, { ocr: record.ocr, timeoutMs: record.ocr ? 300000 : 60000,
          onProgress: progress => {
            if (this.documents.get(relPath) !== record) return;
            record.progress = progress;
            if (Date.now() - lastProgressNotification >= 100) {
              lastProgressNotification = Date.now();
              this.onChange();
            }
          } });
        const after = await fs.stat(file);
        if (`${after.size}:${after.mtimeMs}` !== signature) throw new Error('PDF changed during extraction. Retry indexing.');
        record.pages = result.pages;
        record.status = result.status;
        delete record.progress;
      } catch (error) { record.status = 'error'; record.error = error.message; }
      if (this.documents.get(relPath) === record) await this.addDocumentPostings(record);
      this.onChange();
    }
    for (const key of this.documents.keys()) if (!found.has(key)) this.invalidate(key);
    await fs.mkdir(path.dirname(this.indexPath), { recursive: true });
    const temporary = `${this.indexPath}.${require('crypto').randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify({ version: 1, documents: [...this.documents.values()] }), 'utf8');
      await fs.rename(temporary, this.indexPath);
    } finally { await fs.rm(temporary, { force: true }); }
    this.onChange();
  }

  async rebuildPostings() {
    this.pages.clear();
    this.postings.clear();
    this.documentPages.clear();
    let batchStarted = Date.now();
    for (const document of this.documents.values()) {
      await this.addDocumentPostings(document);
      if (Date.now() - batchStarted >= 8) {
        await new Promise(resolve => setImmediate(resolve));
        batchStarted = Date.now();
      }
    }
  }

  removeDocumentPostings(documentPath) {
    for (const key of this.documentPages.get(documentPath) || []) {
      const entry = this.pages.get(key);
      for (const term of entry.terms) {
        const posting = this.postings.get(term);
        posting.delete(key);
        if (!posting.size) this.postings.delete(term);
      }
      this.pages.delete(key);
    }
    this.documentPages.delete(documentPath);
  }

  async addDocumentPostings(document) {
    if (document.status !== 'ready') return;
    const keys = new Set();
    this.documentPages.set(document.path, keys);
    let batchStarted = Date.now();
    for (const page of document.pages) {
      if (this.documents.get(document.path) !== document) return;
      const key = `${document.path}\0${page.page}`;
      const terms = new Set(normalizeTextToTerms(page.text));
      keys.add(key);
      this.pages.set(key, { document, page, terms });
      for (const term of terms) {
        if (!this.postings.has(term)) this.postings.set(term, new Set());
        this.postings.get(term).add(key);
      }
      if (Date.now() - batchStarted >= 8) {
        await new Promise(resolve => setImmediate(resolve));
        batchStarted = Date.now();
      }
    }
  }

  search(text) {
    const terms = [...new Set(normalizeTextToTerms(text))];
    if (!terms.length) return [];
    const sets = terms.map(term => this.postings.get(term) || new Set()).sort((left, right) => left.size - right.size);
    const phrases = [...String(text).matchAll(/"([^"\n]+)"/g)].map(match => match[1].toLowerCase().replace(/\s+/g, ' '));
    return [...sets[0]].filter(key => sets.every(set => set.has(key)) &&
      phrases.every(phrase => this.pages.get(key).page.text.toLowerCase().replace(/\s+/g, ' ').includes(phrase))).slice(0, 100).map(key => {
      const { document, page } = this.pages.get(key);
      const lower = page.text.toLowerCase();
      const offset = Math.max(0, lower.indexOf(terms[0]));
      return { notePath: document.notePath, attachmentPath: document.path, name: document.name, page: page.page,
        snippet: page.text.slice(Math.max(0, offset - 60), offset + 180), matchedTerms: terms,
        source: page.source, confidence: page.confidence, kind: /\.pdf$/i.test(document.path) ? 'pdf' : 'image' };
    });
  }

  statuses() {
    return [...this.documents.values()].map(({ pages, ...entry }) => entry);
  }

  invalidate(relativePath) {
    this.documents.delete(relativePath);
    this.removeDocumentPostings(relativePath);
  }

  retry() {
    for (const entry of this.documents.values()) if (entry.status === 'error') entry.signature = null;
    return this.refresh(this.notes);
  }

  recognizeScans() {
    for (const entry of this.documents.values()) {
      if (entry.status === 'needs-ocr' || (entry.status === 'ready' && !entry.ocr && entry.pages.some(page => !page.text.trim()))) {
        entry.ocr = true;
        this.ocrPreferences.add(entry.path);
        entry.signature = null;
      }
    }
    return this.refresh(this.notes);
  }
}

module.exports = PdfAttachmentIndex;
