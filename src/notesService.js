const FileManager = require('./fileManager');
const IndexManager = require('./indexManager');
const SearchManager = require('./searchManager');
const { SYNONYMS_FILE_NAME } = require('./searchSynonyms');
const PdfAttachmentIndex = require('./pdfAttachmentIndex');
const { parseSearchFilters, matchesSearchFilters } = require('./searchFilters');
const { SearchEnrichmentManager } = require('./searchEnrichmentManager');
const RevisionStore = require('./revisionStore');
const SlugManager = require('./slugManager');
const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');
const {
  decodeLogseqTitle,
  stripLogseqImageAnnotations,
  rewriteWikiLinks,
  rewriteAssetLinks,
  validateLogseqImportSourceShape
} = require('./logseqImport');

const INCOMPLETE_TASKS_SLUG = '__incomplete-tasks__';
const INCOMPLETE_TASKS_PATH = '__virtual__/incomplete-tasks.md';
const INCOMPLETE_TASKS_TITLE = 'Incomplete Tasks';
const AUTOSAVE_REVISION_COALESCE_MS = 5 * 60 * 1000;
const DELETED_NOTE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * NotesService - Core business logic layer that orchestrates file operations,
 * indexing, and search functionality. This service ensures consistency between
 * file operations and index updates, making it easy to test in isolation.
 */
class NotesService {
  constructor(settings = {}) {
    // Allow dependency injection for testing
    this.settings = Object.assign({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      indexes_directory: path.join(process.cwd(), 'data', 'indexes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments'),
      history_directory: null,
      collection_root: null,
      enable_content_hashing: false,
      enable_search_enrichment: false,
      enable_search_semantics: false,
      search_enrichment_runner: null,
      enable_pdf_search: false,
      deleted_note_retention_ms: DELETED_NOTE_RETENTION_MS
    }, settings);

    this.collectionRoot = this.settings.collection_root || this.deriveCollectionRoot(this.settings.notes_directory);
    this.settings.history_directory = this.settings.history_directory || this.deriveHistoryDirectory(
      this.settings.notes_directory,
      this.collectionRoot
    );

    this.fileManager = new FileManager({
      notes_directory: this.settings.notes_directory,
      attachments_directory: this.settings.attachments_directory
    });
    this.revisionStore = new RevisionStore({
      history_directory: this.settings.history_directory
    });
    
    this.indexManager = new IndexManager({
      notes_directory: this.settings.notes_directory,
      indexes_directory: this.settings.indexes_directory,
      collection_root: this.collectionRoot,
      enable_content_hashing: this.settings.enable_content_hashing
    });
    
    this.searchManager = new SearchManager(this.indexManager, this.fileManager, {
      enableSemanticSearch: this.settings.enable_search_semantics !== false,
      synonymsPath: path.join(path.dirname(this.settings.indexes_directory), SYNONYMS_FILE_NAME)
    });
    this.searchEnrichmentManager = new SearchEnrichmentManager({
      indexManager: this.indexManager,
      saveIndexes: () => this.indexManager.saveIndexes(),
      enabled: this.settings.enable_search_enrichment !== false,
      runner: this.settings.search_enrichment_runner || undefined
    });
    
    this.slugManager = new SlugManager(this.settings.notes_directory);
    this.pdfAttachmentIndex = this.settings.enable_pdf_search ? new PdfAttachmentIndex({
      collectionRoot: this.collectionRoot, attachmentsDirectory: this.settings.attachments_directory,
      indexesDirectory: this.settings.indexes_directory
    }) : null;
  }

  refreshPdfAttachments() {
    if (!this.pdfAttachmentIndex) return Promise.resolve();
    const notes = Object.values(this.indexManager.searchDocuments || {}).map(document => ({ path: document.path }));
    return this.pdfAttachmentIndex.refresh(notes);
  }

  deriveCollectionRoot(notesDirectory) {
    const normalized = path.normalize(notesDirectory);
    if (
      path.basename(normalized) === 'notes' &&
      path.basename(path.dirname(normalized)) === 'data'
    ) {
      return path.dirname(path.dirname(normalized));
    }
    return path.dirname(normalized);
  }

  deriveHistoryDirectory(notesDirectory, collectionRoot) {
    const normalized = path.normalize(notesDirectory);
    if (
      path.basename(normalized) === 'notes' &&
      path.basename(path.dirname(normalized)) === 'data'
    ) {
      return path.join(path.dirname(normalized), 'history');
    }
    return path.join(collectionRoot || path.dirname(normalized), 'data', 'history');
  }

  toCollectionRelative(filePath) {
    return path.relative(this.collectionRoot, filePath).replace(/\\/g, '/');
  }

  resolveCollectionNotePath(relPath) {
    if (typeof relPath !== 'string' || !relPath.trim()) {
      throw new Error('Note path must be a non-empty collection-relative path');
    }
    if (relPath.includes('\0') || path.isAbsolute(relPath)) {
      throw new Error('Note path must be collection-relative');
    }

    const collectionRoot = path.resolve(this.collectionRoot);
    const fullPath = path.resolve(collectionRoot, relPath);
    const normalizedRelPath = path.relative(collectionRoot, fullPath);
    if (
      !normalizedRelPath ||
      normalizedRelPath === '..' ||
      normalizedRelPath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(normalizedRelPath)
    ) {
      throw new Error('Note path resolves outside the active collection');
    }
    if (path.extname(fullPath).toLowerCase() !== '.md') {
      throw new Error('Note path must reference a Markdown file');
    }

    return {
      fullPath,
      relPath: normalizedRelPath.replace(/\\/g, '/')
    };
  }

  async getFileStat(filePath) {
    return fs.stat(filePath);
  }

  async buildFreshnessForNote(fullPath, metadata = {}, content = '', stat = null, rawContent = null) {
    const effectiveStat = stat || await this.getFileStat(fullPath);
    const title = metadata.title || path.basename(fullPath, '.md');
    const contentHash = this.settings.enable_content_hashing
      ? this.indexManager.createContentHash(title, content)
      : undefined;
    const freshness = this.indexManager.normalizeFreshness(effectiveStat, contentHash);
    const saveTokenSource = rawContent == null
      ? this.fileManager.serializeNote(metadata || {}, content || '')
      : String(rawContent || '');

    return {
      ...freshness,
      saveToken: crypto.createHash('sha1').update(saveTokenSource, 'utf8').digest('hex')
    };
  }

  async getExternalFileSnapshot(filePath) {
    const stat = await this.getFileStat(filePath);
    const previous = this.indexManager.getNoteFreshness(filePath);
    const coarse = this.indexManager.normalizeFreshness(stat);

    if (this.indexManager.sameFreshness(previous, coarse)) {
      return { stat, previous, coarse, skip: true };
    }

    if (!this.settings.enable_content_hashing) {
      return { stat, previous, coarse, skip: false };
    }

    const { metadata, content } = await this.fileManager.readNote(filePath);
    const detailed = this.indexManager.normalizeFreshness(
      stat,
      this.indexManager.createContentHash(metadata.title || path.basename(filePath, '.md'), content)
    );
    const document = this.indexManager.searchDocuments[path.basename(filePath, '.md')];
    const indexedMetadata = document ? [document.tags || [], document.createdAt || null, document.updatedAt || null] : null;
    const currentMetadata = [Array.isArray(metadata.tags) ? metadata.tags.map(String) : [],
      metadata.created_at || null, metadata.updated_at || null];
    const sameSearchMetadata = JSON.stringify(indexedMetadata) === JSON.stringify(currentMetadata);

    return {
      stat,
      previous,
      coarse,
      detailed,
      metadata,
      content,
      skip: this.indexManager.sameContentHash(previous, detailed) && sameSearchMetadata
    };
  }

  buildSearchEnrichmentJob(notePath, title, content, metadata = {}, reason = 'update') {
    if (!this.settings.enable_search_enrichment) return null;

    const slug = path.basename(notePath, '.md');
    const document = this.indexManager.searchDocuments[slug];
    if (!document) return null;

    const canonicalTitle = document.title || title || slug;
    const canonicalContent = typeof document.plainContent === 'string'
      ? document.plainContent
      : String(content || '').replace(/\r/g, '').trim();

    return {
      slug,
      relPath: this.toCollectionRelative(notePath),
      reason,
      title: canonicalTitle,
      content: canonicalContent,
      noteType: document.noteType || 'mixed',
      headings: document.headings || [],
      tags: Array.isArray(metadata.tags) ? metadata.tags : (document.tags || []),
      links: document.links || [],
      tasks: document.tasks || [],
      contentHash: this.indexManager.createContentHash(canonicalTitle, canonicalContent)
    };
  }

  enqueueSearchEnrichmentForNote(notePath, title, content, metadata = {}, reason = 'update') {
    const job = this.buildSearchEnrichmentJob(notePath, title, content, metadata, reason);
    if (!job) return null;
    return this.searchEnrichmentManager.enqueue(job);
  }

  async enqueueSearchEnrichmentByRelPath(relPath, reason = 'update') {
    if (!this.settings.enable_search_enrichment || this.isVirtualIncompleteTasksPath(relPath)) {
      return null;
    }

    const { fullPath } = this.resolveCollectionNotePath(relPath);
    const { metadata, content } = await this.fileManager.readNote(fullPath);
    return this.enqueueSearchEnrichmentForNote(
      fullPath,
      metadata.title || path.basename(fullPath, '.md'),
      content,
      metadata,
      reason
    );
  }

  isVirtualIncompleteTasksPath(relPath) {
    return relPath === INCOMPLETE_TASKS_PATH || relPath === INCOMPLETE_TASKS_SLUG;
  }

  buildIncompleteTasksNote() {
    const groupedTasks = this.indexManager.getIncompleteTasks();
    const sections = ['# Incomplete Tasks', ''];
    const taskRefs = [];

    if (groupedTasks.length === 0) {
      sections.push('No incomplete tasks.');
    } else {
      groupedTasks.forEach(group => {
        sections.push(`## [[${group.slug}]]`);
        sections.push('');
        group.tasks.forEach(task => {
          sections.push(`- [ ] ${task.text}`);
          taskRefs.push({
            sourceSlug: group.slug,
            sourcePath: group.path,
            taskId: task.id,
            line: task.line,
            text: task.text
          });
        });
        sections.push('');
      });
    }

    while (sections.length > 0 && sections[sections.length - 1] === '') {
      sections.pop();
    }

    return {
      metadata: {
        title: INCOMPLETE_TASKS_TITLE,
        virtual: true
      },
      content: sections.join('\n'),
      path: INCOMPLETE_TASKS_PATH,
      slug: INCOMPLETE_TASKS_SLUG,
      virtual: {
        type: 'incomplete-tasks',
        editable: false,
        taskRefs
      }
    };
  }

  /**
   * Initialize the service by loading existing indexes
   */
  async initialize(options = {}) {
    const {
      deferHealthCheck = false
    } = options;
    const loadResult = await this.indexManager.loadIndexes();
    let persistedDuringInitialize = false;

    // Existing external collections may have notes on disk but no saved indexes yet.
    // Rebuild once on initialization so list/search/sidebar state reflects the collection contents.
    try {
      const markdownFiles = await this.indexManager.listMarkdownFiles(this.settings.notes_directory);
      const hasIndexedNotes = Object.keys(this.indexManager.titleIndex || {}).length > 0;
      const hasSearchDocuments = Object.keys(this.indexManager.searchDocuments || {}).length > 0;
      if (markdownFiles.length > 0 && (!hasIndexedNotes || !hasSearchDocuments)) {
        console.log(
          `NOTES-SERVICE: Bootstrapping indexes for ${markdownFiles.length} markdown files in ${this.settings.notes_directory}`
        );
        await this.indexManager.rebuildIndexes();
        persistedDuringInitialize = true;
      }
    } catch (bootstrapError) {
      console.error('NOTES-SERVICE: Failed to inspect collection for bootstrap:', bootstrapError);
    }

    if (
      !persistedDuringInitialize &&
      loadResult &&
      (loadResult.repairedFastBacklinks || loadResult.repairedSearchIndexes)
    ) {
      await this.indexManager.saveIndexes();
      persistedDuringInitialize = true;
    }

    try {
      await this.cleanupDeletedNotes();
    } catch (cleanupError) {
      console.warn('NOTES-SERVICE: Deleted note cleanup failed:', cleanupError.message);
    }

    if (this.pdfAttachmentIndex) void this.refreshPdfAttachments().catch(error => console.warn('PDF indexing failed:', error.message));
    if (deferHealthCheck) {
      return {
        deferred: true,
        persistedDuringInitialize,
        loadResult
      };
    }

    return this.ensureIndexHealth({ allowFullRebuild: true });
  }

  async ensureIndexHealth(options = {}) {
    const {
      allowFullRebuild = false,
      onStatus = null,
      onRebuildProgress = null
    } = options;

    const emitStatus = (status) => {
      if (typeof onStatus === 'function') {
        onStatus(status);
      }
    };

    emitStatus({ phase: 'checking', message: 'Checking index health' });
    const validation = this.indexManager.validateLinkGraph();
    console.log('NOTES-SERVICE: Link graph validation:', validation);

    if (validation.valid) {
      console.log('NOTES-SERVICE: Link graph validation passed');
      return {
        ok: true,
        valid: true,
        changed: false,
        repaired: false,
        rebuilt: false,
        validation
      };
    }

    console.warn('NOTES-SERVICE: Link graph validation failed, attempting targeted repair');
    emitStatus({ phase: 'repairing', message: 'Repairing index links' });
    const repairResult = await this.indexManager.repairLinkGraphFromValidation(validation);

    if (repairResult.changed) {
      await this.indexManager.saveIndexes();
    }

    const repairedValidation = this.indexManager.validateLinkGraph();
    if (repairedValidation.valid) {
      console.log('NOTES-SERVICE: Targeted link graph repair succeeded');
      return {
        ok: true,
        valid: true,
        changed: repairResult.changed,
        repaired: true,
        rebuilt: false,
        validation: repairedValidation,
        repairResult
      };
    }

    console.warn('NOTES-SERVICE: Targeted repair did not fully resolve index health');
    if (!allowFullRebuild) {
      return {
        ok: false,
        valid: false,
        changed: repairResult.changed,
        repaired: repairResult.changed,
        rebuilt: false,
        validation: repairedValidation,
        repairResult
      };
    }

    console.warn('NOTES-SERVICE: Falling back to full background rebuild');
    emitStatus({ phase: 'rebuilding', message: 'Rebuilding indexes', progress: null });
    await this.rebuildIndexes((processed, total) => {
      emitStatus({
        phase: 'rebuilding',
        message: `Rebuilding indexes (${processed}/${total})`,
        progress: { processed, total }
      });
      if (typeof onRebuildProgress === 'function') {
        onRebuildProgress(processed, total);
      }
    });

    const rebuiltValidation = this.indexManager.validateLinkGraph();
    return {
      ok: rebuiltValidation.valid,
      valid: rebuiltValidation.valid,
      changed: true,
      repaired: repairResult.changed,
      rebuilt: true,
      validation: rebuiltValidation,
      repairResult
    };
  }

  /**
   * List all notes with their metadata and link statistics
   */
  async listNotes() {
    console.log('NOTES-SERVICE: listNotes called');
    
    const notes = Object.entries(this.indexManager.titleIndex)
      .map(([slug, relPath]) => ({
        slug,
        path: relPath,
        title: this.indexManager.searchDocuments[slug]?.title || slug,
        freshness: this.indexManager.noteFreshness[slug] || null
      }))
      .sort((a, b) => {
        const aHome = a.slug === 'home';
        const bHome = b.slug === 'home';
        if (aHome !== bHome) return aHome ? -1 : 1;

        const aMtime = Number(a.freshness?.mtimeMs || 0);
        const bMtime = Number(b.freshness?.mtimeMs || 0);
        if (bMtime !== aMtime) return bMtime - aMtime;
        return a.slug.localeCompare(b.slug);
      })
      .map(({ freshness, ...note }) => note);
    notes.unshift({
      slug: INCOMPLETE_TASKS_SLUG,
      path: INCOMPLETE_TASKS_PATH,
      title: INCOMPLETE_TASKS_TITLE,
      virtual: true
    });
    
    const linkStats = this.indexManager.getLinkStats();
    
    console.log(`NOTES-SERVICE: listNotes returning ${notes.length} notes`);
    console.log('NOTES-SERVICE: listNotes linkStats summary:', {
      totalNotes: Object.keys(linkStats).length,
      notesWithBacklinks: Object.values(linkStats).filter(s => s.inbound > 0).length,
      notesWithForwardLinks: Object.values(linkStats).filter(s => s.outbound > 0).length
    });
    
    // Validate linkStats before returning
    const validation = this.validateLinkStats(linkStats);
    if (!validation.valid) {
      console.error('NOTES-SERVICE: listNotes validation FAILED:', validation.errors);
    } else {
      console.log('NOTES-SERVICE: listNotes validation passed');
    }
    
    return {
      notes,
      linkStats
    };
  }

  /**
   * Read a note by its relative path
   */
  async readNote(relPath) {
    if (this.isVirtualIncompleteTasksPath(relPath)) {
      return this.buildIncompleteTasksNote();
    }
    const { fullPath } = this.resolveCollectionNotePath(relPath);
    const raw = await this.fileManager.readRawNote(fullPath);
    const note = this.fileManager.parseNote(raw);
    const stat = await this.getFileStat(fullPath);
    return {
      ...note,
      freshness: await this.buildFreshnessForNote(fullPath, note.metadata || {}, note.content || '', stat, raw)
    };
  }

  async readRawNoteSnapshot(relPath) {
    const { fullPath } = this.resolveCollectionNotePath(relPath);
    const raw = await this.fileManager.readRawNote(fullPath);
    const parsed = this.fileManager.parseNote(raw);
    const stat = await this.getFileStat(fullPath);
    return {
      relPath: this.toCollectionRelative(fullPath),
      fullPath,
      raw,
      stat,
      metadata: parsed.metadata || {},
      content: parsed.content || '',
      freshness: await this.buildFreshnessForNote(fullPath, parsed.metadata || {}, parsed.content || '', stat, raw)
    };
  }

  async createRevisionSnapshot(relPath, options = {}) {
    if (this.isVirtualIncompleteTasksPath(relPath)) {
      throw new Error('Incomplete Tasks is a derived page and has no revision history');
    }

    const snapshot = await this.readRawNoteSnapshot(relPath);
    return this.revisionStore.createRevision(snapshot.relPath, snapshot, options);
  }

  async listNoteHistory(relPath) {
    if (this.isVirtualIncompleteTasksPath(relPath)) {
      return [];
    }
    const { relPath: normalizedRelPath } = this.resolveCollectionNotePath(relPath);
    return this.revisionStore.listRevisions(normalizedRelPath);
  }

  async listDeletedNotes(options = {}) {
    if (options.cleanup !== false) {
      await this.cleanupDeletedNotes();
    }

    const candidates = await this.revisionStore.listLatestRevisionByNote();
    const deletedNotes = [];

    for (const candidate of candidates) {
      const latest = candidate.latest || {};
      if (latest.reason !== 'delete') {
        continue;
      }

      const fullPath = path.join(this.collectionRoot, candidate.relPath);
      try {
        await fs.access(fullPath);
        continue;
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }

      deletedNotes.push({
        path: candidate.relPath,
        title: latest.title || path.basename(candidate.relPath, '.md'),
        deletedAt: latest.createdAt,
        revisionId: latest.revisionId,
        preview: latest.preview || '',
        byteSize: latest.byteSize || 0
      });
    }

    return deletedNotes;
  }

  async cleanupDeletedNotes(options = {}) {
    const now = options.now instanceof Date ? options.now : new Date();
    const retentionMs = Number.isFinite(options.retentionMs)
      ? options.retentionMs
      : this.settings.deleted_note_retention_ms;
    const cutoff = now.getTime() - retentionMs;
    const candidates = await this.revisionStore.listLatestRevisionByNote();
    const removed = [];

    for (const candidate of candidates) {
      const latest = candidate.latest || {};
      if (latest.reason !== 'delete') {
        continue;
      }

      const deletedAt = Date.parse(latest.createdAt || 0);
      if (!Number.isFinite(deletedAt) || deletedAt > cutoff) {
        continue;
      }

      const fullPath = path.join(this.collectionRoot, candidate.relPath);
      try {
        await fs.access(fullPath);
        continue;
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }

      const historyDir = await this.revisionStore.deleteHistoryForNote(candidate.relPath);
      removed.push({
        path: candidate.relPath,
        title: latest.title || path.basename(candidate.relPath, '.md'),
        deletedAt: latest.createdAt,
        historyDir
      });
    }

    return {
      ok: true,
      removed,
      removedCount: removed.length
    };
  }

  async readNoteRevision(relPath, revisionId) {
    if (this.isVirtualIncompleteTasksPath(relPath)) {
      throw new Error('Incomplete Tasks is a derived page and has no revision history');
    }
    const { relPath: normalizedRelPath } = this.resolveCollectionNotePath(relPath);
    return this.revisionStore.readRevision(normalizedRelPath, revisionId);
  }

  async shouldCreateRevisionForSave(relPath, reason = 'update') {
    if (reason !== 'autosave') {
      return true;
    }

    const revisions = await this.listNoteHistory(relPath);
    const latest = Array.isArray(revisions) && revisions.length > 0 ? revisions[0] : null;
    if (!latest || latest.reason !== 'autosave') {
      return true;
    }

    const latestTime = Date.parse(latest.createdAt || 0);
    if (!Number.isFinite(latestTime)) {
      return true;
    }

    return Date.now() - latestTime >= AUTOSAVE_REVISION_COALESCE_MS;
  }

  async restoreNoteRevision(relPath, revisionId) {
    if (this.isVirtualIncompleteTasksPath(relPath)) {
      throw new Error('Incomplete Tasks is a derived page and cannot be restored');
    }

    const { fullPath, relPath: normalizedRelPath } = this.resolveCollectionNotePath(relPath);
    const revision = await this.revisionStore.readRevision(normalizedRelPath, revisionId);
    let currentSnapshot = null;

    try {
      currentSnapshot = await this.readRawNoteSnapshot(normalizedRelPath);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    if (currentSnapshot && String(currentSnapshot.raw || '') !== String(revision.raw || '')) {
      await this.revisionStore.createRevision(normalizedRelPath, currentSnapshot, {
        reason: 'restore-backup'
      });
    }

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await this.fileManager.writeRawNote(fullPath, revision.raw || '');

    const { metadata, content } = await this.fileManager.readNote(fullPath);
    const stat = await this.getFileStat(fullPath);
    this.indexManager.updateNoteTokensAndLinks(
      fullPath,
      metadata.title || path.basename(fullPath, '.md'),
      content,
      stat,
      metadata
    );
    await this.indexManager.saveIndexes();
    this.enqueueSearchEnrichmentForNote(
      fullPath,
      metadata.title || path.basename(fullPath, '.md'),
      content,
      metadata,
      'restore'
    );

    return {
      ok: true,
      currentPath: normalizedRelPath,
      revisionId,
      restoredRevision: {
        revisionId: revision.revisionId,
        createdAt: revision.createdAt,
        reason: revision.reason || 'update',
        title: revision.title || metadata.title || path.basename(fullPath, '.md'),
        preview: revision.preview || ''
      },
      note: {
        metadata,
        content,
        freshness: await this.buildFreshnessForNote(
          fullPath,
          metadata || {},
          content || '',
          stat,
          await this.fileManager.readRawNote(fullPath)
        )
      },
      freshness: await this.buildFreshnessForNote(
        fullPath,
        metadata || {},
        content || '',
        stat,
        await this.fileManager.readRawNote(fullPath)
      ),
      linkStats: this.indexManager.getLinkStats()
    };
  }

  /**
   * Create a new note with automatic slug generation
   */
  async createNote(title, content = '') {
    console.log(`NOTES-SERVICE: createNote called with title: "${title}"`);
    
    const slug = await this.slugManager.ensureUniqueSlug(this.slugManager.slugify(title));
    console.log(`NOTES-SERVICE: Generated slug: ${slug}`);
    
    const filepath = await this.fileManager.createNoteWithSlug(title, slug, content);
    
    // Read the note back to get its parsed content
    const { metadata, content: parsedContent } = await this.fileManager.readNote(filepath);
    const stat = await this.getFileStat(filepath);
    
    // Update indexes immediately - this is more efficient than rebuilding everything
    this.indexManager.addToIndex(filepath, metadata.title || title, parsedContent, stat, metadata);
    this.indexManager.updateLinksForNote(filepath, parsedContent);
    this.indexManager.updateTasksForNote(filepath, parsedContent);
    
    // IMPORTANT: If this note was previously referenced by other notes (forward references),
    // those references are already in backLinks[slug]. The validation will now show them
    // as warnings instead of errors since the note now exists.
    
    await this.indexManager.saveIndexes();
    this.enqueueSearchEnrichmentForNote(filepath, metadata.title || title, parsedContent, metadata, 'create');
    
    const relPath = path.relative(this.collectionRoot, filepath).replace(/\\/g, '/');
    const linkStats = this.indexManager.getLinkStats();
    
    console.log(`NOTES-SERVICE: createNote completed for ${slug}`);
    console.log(`NOTES-SERVICE: New note linkStats:`, linkStats[slug]);
    
    // Validate linkStats
    const validation = this.validateLinkStats(linkStats);
    if (!validation.valid) {
      console.error('NOTES-SERVICE: createNote validation FAILED:', validation.errors);
    } else {
      console.log('NOTES-SERVICE: createNote validation passed');
    }
    
    return {
      slug,
      path: relPath,
      currentPath: relPath,
      linkStats
    };
  }

  /**
   * Create a note with a specific slug (useful for testing)
   */
  async createNoteWithSlug(title, slug, content = '') {
    console.log(`NOTES-SERVICE: createNoteWithSlug called with title: "${title}", slug: ${slug}`);
    
    const filepath = await this.fileManager.createNoteWithSlug(title, slug, content);
    
    // Read the note back to get its parsed content
    const { metadata, content: parsedContent } = await this.fileManager.readNote(filepath);
    const stat = await this.getFileStat(filepath);
    
    // Update indexes immediately
    this.indexManager.addToIndex(filepath, metadata.title || title, parsedContent, stat, metadata);
    this.indexManager.updateLinksForNote(filepath, parsedContent);
    this.indexManager.updateTasksForNote(filepath, parsedContent);
    await this.indexManager.saveIndexes();
    this.enqueueSearchEnrichmentForNote(filepath, metadata.title || title, parsedContent, metadata, 'create');
    
    const relPath = path.relative(this.collectionRoot, filepath).replace(/\\/g, '/');
    const linkStats = this.indexManager.getLinkStats();
    
    console.log(`NOTES-SERVICE: createNoteWithSlug completed for ${slug}`);
    console.log(`NOTES-SERVICE: New note linkStats:`, linkStats[slug]);
    
    // Validate linkStats
    const validation = this.validateLinkStats(linkStats);
    if (!validation.valid) {
      console.error('NOTES-SERVICE: createNoteWithSlug validation FAILED:', validation.errors);
    } else {
      console.log('NOTES-SERVICE: createNoteWithSlug validation passed');
    }
    
    return {
      slug,
      path: relPath,
      currentPath: relPath,
      fullPath: filepath,
      linkStats
    };
  }

  /**
   * Update an existing note's content
   */
  async updateNote(relPath, bodyContent, options = {}) {
    if (this.isVirtualIncompleteTasksPath(relPath)) {
      throw new Error('Incomplete Tasks is a derived page and cannot be edited directly');
    }
    const { fullPath, relPath: normalizedRelPath } = this.resolveCollectionNotePath(relPath);
    const slug = path.basename(fullPath, '.md');
    
    console.log(`NOTES-SERVICE: updateNote called for ${slug}`);

    const existingSnapshot = await this.readRawNoteSnapshot(normalizedRelPath);
    const expectedFreshness = options && options.expectedFreshness ? options.expectedFreshness : null;
    const freshnessMismatch = expectedFreshness && (
      (expectedFreshness.saveToken && expectedFreshness.saveToken !== existingSnapshot.freshness.saveToken) ||
      (!expectedFreshness.saveToken && !this.indexManager.sameFreshness(expectedFreshness, existingSnapshot.freshness))
    );
    if (freshnessMismatch) {
      return {
        ok: false,
        conflict: true,
        code: 'save-conflict',
        message: 'Note changed on disk since it was loaded',
        currentPath: normalizedRelPath,
        expectedFreshness,
        actualFreshness: existingSnapshot.freshness,
        diskNote: {
          metadata: existingSnapshot.metadata,
          content: existingSnapshot.content,
          freshness: existingSnapshot.freshness
        }
      };
    }
    const contentChanged = String(existingSnapshot.content || '') !== String(bodyContent || '');
    const saveReason = options && options.saveReason ? options.saveReason : 'update';
    if (contentChanged && await this.shouldCreateRevisionForSave(normalizedRelPath, saveReason)) {
      await this.revisionStore.createRevision(normalizedRelPath, existingSnapshot, {
        reason: saveReason
      });
    }
    
    // Update the file
    await this.fileManager.updateNote(fullPath, bodyContent);
    
    // Read back to get the updated metadata and content
    const { metadata, content } = await this.fileManager.readNote(fullPath);
    const stat = await this.getFileStat(fullPath);
    const savedRaw = await this.fileManager.readRawNote(fullPath);
    
    // Update indexes incrementally
    this.indexManager.updateNoteTokensAndLinks(
      fullPath, 
      metadata.title || path.basename(fullPath, '.md'), 
      content,
      stat,
      metadata
    );
    
    await this.indexManager.saveIndexes();
    this.enqueueSearchEnrichmentForNote(
      fullPath,
      metadata.title || path.basename(fullPath, '.md'),
      content,
      metadata,
      'update'
    );
    
    const finalLinkStats = this.indexManager.getLinkStats();

    // Validate linkStats before returning to frontend
    const validation = this.validateLinkStats(finalLinkStats);
    
    if (!validation.valid) {
      console.error(`NOTES-SERVICE: LinkStats validation failed for ${slug}:`, validation.errors);
      
      // Attempt recovery by rebuilding indexes
      console.log(`NOTES-SERVICE: Attempting recovery by rebuilding indexes...`);
      try {
        await this.indexManager.rebuildIndexes();
        await this.indexManager.saveIndexes();
        
        const recoveredLinkStats = this.indexManager.getLinkStats();
        const recoveryValidation = this.validateLinkStats(recoveredLinkStats);
        
        if (recoveryValidation.valid) {
          console.log(`NOTES-SERVICE: Recovery successful, returning recovered linkStats`);
          return {
            ok: true,
            linkStats: recoveredLinkStats,
            recovered: true
          };
        } else {
          console.error(`NOTES-SERVICE: Recovery failed, validation still failing:`, recoveryValidation.errors);
          return {
            ok: false,
            error: 'LinkStats validation failed after recovery attempt',
            validationErrors: recoveryValidation.errors
          };
        }
      } catch (recoveryError) {
        console.error(`NOTES-SERVICE: Recovery attempt threw error:`, recoveryError);
        return {
          ok: false,
          error: 'LinkStats validation failed and recovery attempt failed',
          validationErrors: validation.errors,
          recoveryError: recoveryError.message
        };
      }
    }
    
    return {
      ok: true,
      currentPath: normalizedRelPath,
      freshness: await this.buildFreshnessForNote(fullPath, metadata || {}, content || '', stat, savedRaw),
      linkStats: finalLinkStats
    };
  }

  /**
   * Rename a note and update all backlinks
   */
  async renameNote(relPath, newTitle) {
    if (this.isVirtualIncompleteTasksPath(relPath)) {
      throw new Error('Incomplete Tasks cannot be renamed');
    }
    const { fullPath: oldFullPath, relPath: normalizedOldRelPath } = this.resolveCollectionNotePath(relPath);
    const oldSlug = path.basename(oldFullPath, '.md');
    
    console.log(`NOTES-SERVICE: renameNote called for ${oldSlug} to new title: "${newTitle}"`);
    console.log(`NOTES-SERVICE: BEFORE rename - ${oldSlug} linkStats:`, this.indexManager.getLinkStats()[oldSlug]);
    
    const potentialNewSlug = this.slugManager.slugify(newTitle);
    
    // If the potential slug is the same as current, just update title
    if (potentialNewSlug === oldSlug) {
      console.log(`NOTES-SERVICE: Slug unchanged (${oldSlug}), updating title only`);
      
      const { metadata, content } = await this.fileManager.readNote(oldFullPath);
      metadata.title = newTitle;
      await this.fileManager.updateNoteMetadata(oldFullPath, metadata, content);
      const stat = await this.getFileStat(oldFullPath);
      
      // Update title index (path stays the same)
      this.indexManager.titleIndex[oldSlug] = this.toCollectionRelative(oldFullPath);
      this.indexManager.setNoteFreshness(oldFullPath, stat, metadata.title || oldSlug, content);
      await this.indexManager.saveIndexes();
      this.enqueueSearchEnrichmentForNote(oldFullPath, metadata.title || oldSlug, content, metadata, 'rename');
      
      const linkStats = this.indexManager.getLinkStats();
      console.log(`NOTES-SERVICE: renameNote completed (title only) for ${oldSlug}`);
      console.log(`NOTES-SERVICE: AFTER rename - ${oldSlug} linkStats:`, linkStats[oldSlug]);
      
      return {
        ok: true,
        oldSlug,
        newSlug: oldSlug, // Same slug
        newPath: normalizedOldRelPath, // Same path
        currentPath: normalizedOldRelPath,
        linkStats
      };
    }
    
    // Different slug needed, ensure it's unique
    const newSlug = await this.slugManager.ensureUniqueSlug(potentialNewSlug);
    console.log(`NOTES-SERVICE: Renaming ${oldSlug} to ${newSlug}`);
    
    // Read the current note
    const { metadata, content } = await this.fileManager.readNote(oldFullPath);
    
    // Create new file with new slug and updated title
    const newFilename = `${newSlug}.md`;
    const newFullPath = path.join(path.dirname(oldFullPath), newFilename);
    const newRelPath = this.toCollectionRelative(newFullPath);
    
    metadata.title = newTitle;
    await this.fileManager.createNoteFromMetadata(newFullPath, metadata, content);
    
    // Update all notes that link to the old slug
    const linkStats = this.indexManager.getLinkStats();
    const backlinks = linkStats[oldSlug]?.inboundFrom || [];
    const preservedInboundBacklinks = backlinks.map(slug => slug === oldSlug ? newSlug : slug);
    
    console.log(`NOTES-SERVICE: Updating ${backlinks.length} backlinks from ${oldSlug} to ${newSlug}`);
    
    // Update all notes that reference the old slug
    for (const backlinkSlug of backlinks) {
      const backlinkPath = this.indexManager.titleIndex[backlinkSlug];
      if (backlinkPath) {
        // backlinkPath is now relative to collection root
        const backlinkFullPath = path.join(this.collectionRoot, backlinkPath);
        const { metadata: blMetadata, content: blContent } = await this.fileManager.readNote(backlinkFullPath);
        
        // Replace all instances of [[oldSlug]] with [[newSlug]]
        const oldLinkPattern = new RegExp(`\\[\\[${this.escapeRegex(oldSlug)}\\]\\]`, 'g');
        const updatedContent = blContent.replace(oldLinkPattern, `[[${newSlug}]]`);
        
        if (updatedContent !== blContent) {
          console.log(`NOTES-SERVICE: Updating backlink in ${backlinkSlug}: [[${oldSlug}]] -> [[${newSlug}]]`);
          await this.fileManager.updateNote(backlinkFullPath, updatedContent);
          const backlinkStat = await this.getFileStat(backlinkFullPath);
          
          // Update the backlink note's indexes
          this.indexManager.updateNoteTokensAndLinks(backlinkFullPath, blMetadata.title || backlinkSlug, updatedContent, backlinkStat, blMetadata);
          this.enqueueSearchEnrichmentForNote(backlinkFullPath, blMetadata.title || backlinkSlug, updatedContent, blMetadata, 'rename-backlink');
        }
      }
    }
    
    // Update attachment references in the renamed note's content
    const updatedContent = this.updateAttachmentReferences(content, oldSlug, newSlug);
    if (updatedContent !== content) {
      console.log(`NOTES-SERVICE: Updating attachment references in renamed note ${newSlug}`);
      await this.fileManager.updateNote(newFullPath, updatedContent);
    }
    
    // Update attachment references in all other notes that might reference this note's attachments
    await this.updateAllAttachmentReferences(oldSlug, newSlug);
    
    // Remove old note from indexes and file system
    this.indexManager.removeFromIndex(oldFullPath);
    await this.fileManager.deleteNote(oldFullPath);
    
    // Add new note to indexes (use updated content if it was modified)
    const newNoteStat = await this.getFileStat(newFullPath);
    this.indexManager.addToIndex(newFullPath, metadata.title || newTitle, updatedContent, newNoteStat, metadata);
    this.indexManager.updateLinksForNote(newFullPath, updatedContent);
    this.indexManager.updateTasksForNote(newFullPath, updatedContent);
    this.indexManager.restoreInboundBacklinks(newSlug, preservedInboundBacklinks);
    
    // Move attachments if they exist
    await this.fileManager.moveAttachments(oldSlug, newSlug);
    
    // Save updated indexes
    await this.indexManager.saveIndexes();
    this.enqueueSearchEnrichmentForNote(newFullPath, metadata.title || newTitle, updatedContent, metadata, 'rename');
    
    const finalLinkStats = this.indexManager.getLinkStats();
    console.log(`NOTES-SERVICE: renameNote completed: ${oldSlug} -> ${newSlug}`);
    console.log(`NOTES-SERVICE: AFTER rename - ${newSlug} linkStats:`, finalLinkStats[newSlug]);
    
    // Validate linkStats
    const validation = this.validateLinkStats(finalLinkStats);
    if (!validation.valid) {
      console.error('NOTES-SERVICE: renameNote validation FAILED:', validation.errors);
    } else {
      console.log('NOTES-SERVICE: renameNote validation passed');
    }
    
    return {
      ok: true,
      oldSlug,
      newSlug,
      newPath: newRelPath,
      currentPath: newRelPath,
      linkStats: finalLinkStats
    };
  }

  /**
   * Escape special regex characters
   */
  escapeRegex(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * Update attachment references in content when a note is renamed
   */
  updateAttachmentReferences(content, oldSlug, newSlug) {
    if (!content || oldSlug === newSlug) return content;
    
    // Pattern to match attachment references: ![alt](data/attachments/oldSlug/filename)
    const attachmentPattern = new RegExp(
      `(!\\[[^\\]]*\\]\\(data/attachments/)${this.escapeRegex(oldSlug)}(/[^)]+\\))`,
      'g'
    );
    
    return content.replace(attachmentPattern, `$1${newSlug}$2`);
  }

  /**
   * Update attachment references across all notes that reference the old slug's attachments
   */
  async updateAllAttachmentReferences(oldSlug, newSlug) {
    if (oldSlug === newSlug) return;
    
    // Get all notes to check for attachment references
    const allNotes = Object.entries(this.indexManager.titleIndex);
    
    for (const [slug, notePath] of allNotes) {
      // notePath is now relative to collection root
      const fullPath = path.join(this.collectionRoot, notePath);
      const { metadata, content } = await this.fileManager.readNote(fullPath);
      
      // Check if this note has any attachment references to the old slug
      const attachmentPattern = new RegExp(`data/attachments/${this.escapeRegex(oldSlug)}/`, 'g');
      
      if (attachmentPattern.test(content)) {
        console.log(`NOTES-SERVICE: Updating attachment references in ${slug}`);
        const updatedContent = this.updateAttachmentReferences(content, oldSlug, newSlug);
        
        if (updatedContent !== content) {
          await this.fileManager.updateNote(fullPath, updatedContent);
          const updatedStat = await this.getFileStat(fullPath);
          // Update the note's indexes with the new content
          this.indexManager.updateNoteTokensAndLinks(fullPath, metadata.title || slug, updatedContent, updatedStat, metadata);
        }
      }
    }
  }

  /**
   * Delete a note and update indexes
   */
  async deleteNote(relPath) {
    if (this.isVirtualIncompleteTasksPath(relPath)) {
      throw new Error('Incomplete Tasks cannot be deleted');
    }
    const { fullPath, relPath: normalizedRelPath } = this.resolveCollectionNotePath(relPath);
    const slug = path.basename(fullPath, '.md');
    
    console.log(`NOTES-SERVICE: deleteNote called for ${slug}`);
    console.log(`NOTES-SERVICE: BEFORE delete - ${slug} linkStats:`, this.indexManager.getLinkStats()[slug]);
    
    try {
      const deleteRevision = await this.createRevisionSnapshot(normalizedRelPath, {
        reason: 'delete'
      });

      // Step 1: Remove from indexes first (Requirement 10.1)
      // This ensures we can abort if index updates fail
      try {
        this.indexManager.removeFromIndex(fullPath);
      } catch (indexError) {
        console.error(`NOTES-SERVICE: Index removal failed for ${slug}:`, indexError);
        return {
          ok: false,
          error: `Failed to update indexes: ${indexError.message}`
        };
      }
      
      // Step 2: Delete attachments (Requirement 9.2)
      // We do this before file deletion to ensure cleanup happens
      try {
        const attachmentResult = await this.fileManager.deleteAttachments(slug);
        if (!attachmentResult.ok) {
          // Log warning but continue with note deletion (Requirement 9.3)
          console.warn(`NOTES-SERVICE: Attachment deletion failed for ${slug}:`, attachmentResult.error);
        } else {
          console.log(`NOTES-SERVICE: Attachments deleted successfully for ${slug}`);
        }
      } catch (attachmentError) {
        // Log warning but continue (Requirement 9.3)
        console.warn(`NOTES-SERVICE: Attachment deletion error for ${slug}:`, attachmentError.message);
      }
      
      // Step 3: Delete the note file (Requirement 2.1)
      try {
        await this.fileManager.deleteNote(fullPath);
        console.log(`NOTES-SERVICE: Note file deleted successfully for ${slug}`);
      } catch (fileError) {
        // File deletion failed after index updates (Requirement 10.4)
        console.error(`NOTES-SERVICE: File deletion failed for ${slug}:`, fileError);
        console.error(`NOTES-SERVICE: INCONSISTENT STATE - indexes updated but file still exists`);
        return {
          ok: false,
          error: `Failed to delete note file: ${fileError.message}`,
          inconsistentState: true
        };
      }
      
      // Step 4: Verify file no longer exists (Requirement 2.2)
      try {
        const fs = require('fs').promises;
        await fs.access(fullPath);
        // If we get here, file still exists - this is an error
        console.error(`NOTES-SERVICE: File verification failed - ${slug} still exists after deletion`);
        return {
          ok: false,
          error: 'File still exists after deletion attempt',
          inconsistentState: true
        };
      } catch (accessError) {
        // ENOENT is expected - file should not exist
        if (accessError.code === 'ENOENT') {
          console.log(`NOTES-SERVICE: File deletion verified for ${slug}`);
        } else {
          // Unexpected error during verification
          console.warn(`NOTES-SERVICE: File verification error for ${slug}:`, accessError.message);
        }
      }
      
      // Step 5: Save updated indexes (Requirement 3.3)
      try {
        await this.indexManager.saveIndexes();
        console.log(`NOTES-SERVICE: Indexes saved successfully after deleting ${slug}`);
      } catch (saveError) {
        console.error(`NOTES-SERVICE: Index save failed after deleting ${slug}:`, saveError);
        return {
          ok: false,
          error: `Failed to save indexes: ${saveError.message}`,
          inconsistentState: true
        };
      }
      
      // Step 6: Validate cleanup success (Requirement 3.4)
      const linkStats = this.indexManager.getLinkStats();
      
      // Verify the deleted note is not in linkStats
      if (linkStats[slug] !== undefined) {
        console.error(`NOTES-SERVICE: Cleanup validation failed - ${slug} still exists in linkStats`);
        return {
          ok: false,
          error: 'Note still exists in link statistics after deletion',
          inconsistentState: true
        };
      }
      
      console.log(`NOTES-SERVICE: deleteNote completed for ${slug}`);
      console.log(`NOTES-SERVICE: AFTER delete - ${slug} should not exist in linkStats:`, linkStats[slug] === undefined);
      
      // Step 7: Validate link graph consistency (Requirement 6.1)
      const validation = this.validateLinkStats(linkStats);
      if (!validation.valid) {
        console.error('NOTES-SERVICE: deleteNote validation FAILED:', validation.errors);
        // Attempt automatic repair
        console.log('NOTES-SERVICE: Attempting to repair link graph...');
        try {
          await this.indexManager.rebuildIndexes();
          await this.indexManager.saveIndexes();
          const repairedLinkStats = this.indexManager.getLinkStats();
          const repairValidation = this.validateLinkStats(repairedLinkStats);
          
          if (repairValidation.valid) {
            console.log('NOTES-SERVICE: Link graph repaired successfully');
            return {
              ok: true,
              linkStats: repairedLinkStats,
              repaired: true
            };
          } else {
            console.error('NOTES-SERVICE: Link graph repair failed:', repairValidation.errors);
            return {
              ok: false,
              error: 'Link graph validation failed after deletion',
              validationErrors: repairValidation.errors
            };
          }
        } catch (repairError) {
          console.error('NOTES-SERVICE: Link graph repair error:', repairError);
          return {
            ok: false,
            error: 'Link graph validation failed and repair attempt failed',
            validationErrors: validation.errors
          };
        }
      } else {
        console.log('NOTES-SERVICE: deleteNote validation passed');
      }
      
      // Return updated link statistics on success (task requirement)
      return {
        ok: true,
        currentPath: null,
        deletedRevision: deleteRevision,
        linkStats
      };
      
    } catch (unexpectedError) {
      // Catch any unexpected errors
      console.error(`NOTES-SERVICE: Unexpected error during deleteNote for ${slug}:`, unexpectedError);
      return {
        ok: false,
        error: `Unexpected error: ${unexpectedError.message}`
      };
    }
  }

  /**
   * Search notes by query
   */
  async search(query) {
    const response = await this.searchManager.search(query);
    if (!this.pdfAttachmentIndex) return response;
    const parsed = parseSearchFilters(query);
    const attachmentMatches = this.pdfAttachmentIndex.search(parsed.text).map(match => {
      const parent = this.searchManager.findDocumentByPath(match.notePath);
      if (!parent || !matchesSearchFilters(parent, parsed.filters)) return null;
      return { path: parent.path, title: `${match.name}${match.kind === 'image' ? '' : ` — page ${match.page}`}`, snippet: match.snippet,
        explanation: `${match.kind === 'image' ? 'Image' : 'PDF'} attachment in ${parent.title}${match.kind === 'image' ? '' : `, page ${match.page}`}${match.source === 'ocr' ? ' (OCR)' : ''}`, noteType: match.kind || 'pdf', matchType: 'attachment',
        score: 0, matchedTerms: match.matchedTerms, attachment: { path: match.attachmentPath, page: match.page, name: match.name, source: match.source, confidence: match.confidence, kind: match.kind } };
    }).filter(Boolean);
    return { ...response, attachmentMatches, results: [...response.results, ...attachmentMatches] };
  }

  async importLogseqNotes(sourceRoot) {
    const sourceStat = await fs.stat(sourceRoot);
    const sourceEntries = await fs.readdir(sourceRoot, { withFileTypes: true });
    const validation = validateLogseqImportSourceShape(sourceRoot, sourceStat, sourceEntries);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const pagesDir = path.join(sourceRoot, 'pages');
    const pageEntries = (await fs.readdir(pagesDir, { withFileTypes: true }))
      .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
      .sort((a, b) => a.name.localeCompare(b.name));

    const reservedSlugs = new Set(Object.keys(this.indexManager.titleIndex));
    const titleToSlug = new Map();
    const importPlan = [];
    const globalWarnings = [];

    const reserveSlug = (baseSlug) => {
      const normalizedBase = baseSlug || 'imported-note';
      let candidate = normalizedBase;
      let index = 1;
      while (reservedSlugs.has(candidate)) {
        candidate = `${normalizedBase}-${index++}`;
      }
      reservedSlugs.add(candidate);
      return candidate;
    };

    for (const entry of pageEntries) {
      const fileBaseName = path.basename(entry.name, '.md');
      const title = decodeLogseqTitle(fileBaseName);
      const desiredSlug = this.slugManager.slugify(title) || 'imported-note';
      const slug = reserveSlug(desiredSlug);

      if (slug !== desiredSlug) {
        globalWarnings.push({
          type: 'slug-collision',
          noteTitle: title,
          desiredSlug,
          slug
        });
      }

      titleToSlug.set(title, slug);
      titleToSlug.set(title.toLowerCase(), slug);
      titleToSlug.set(fileBaseName, slug);
      titleToSlug.set(fileBaseName.toLowerCase(), slug);

      importPlan.push({
        sourceFile: path.join(pagesDir, entry.name),
        sourceName: entry.name,
        title,
        slug
      });
    }

    const report = {
      source: sourceRoot,
      importedAt: new Date().toISOString(),
      notesImported: 0,
      assetsCopied: 0,
      notesSkipped: [],
      notesWithWarnings: [],
      warnings: [...globalWarnings]
    };

    for (const note of importPlan) {
      const noteWarnings = [];

      try {
        let content = await fs.readFile(note.sourceFile, 'utf8');
        content = stripLogseqImageAnnotations(content);
        content = rewriteWikiLinks(content, titleToSlug, noteWarnings, note.title);

        if (content.includes('data:image/')) {
          noteWarnings.push({
            type: 'inline-base64-image',
            noteTitle: note.title
          });
        }

        const assetRewrite = await rewriteAssetLinks(content, {
          sourceRoot,
          noteSlug: note.slug,
          attachmentsDirectory: this.fileManager.settings.attachments_directory,
          warnings: noteWarnings,
          noteTitle: note.title
        });

        const targetPath = path.join(this.fileManager.settings.notes_directory, `${note.slug}.md`);
        await this.fileManager.createNoteFromMetadata(targetPath, { title: note.title }, assetRewrite.content);

        report.notesImported += 1;
        report.assetsCopied += assetRewrite.assetsCopied;

        if (noteWarnings.length > 0) {
          report.notesWithWarnings.push({
            title: note.title,
            slug: note.slug,
            warnings: noteWarnings
          });
          report.warnings.push(...noteWarnings);
        }
      } catch (error) {
        report.notesSkipped.push({
          sourceFile: note.sourceName,
          title: note.title,
          error: error.message
        });
      }
    }

    const importsDir = path.join(this.collectionRoot, 'imports');
    await fs.mkdir(importsDir, { recursive: true });
    await fs.writeFile(
      path.join(importsDir, 'logseq-import-report.json'),
      JSON.stringify(report, null, 2),
      'utf8'
    );

    await this.rebuildIndexes();

    return report;
  }

  /**
   * Rebuild all indexes from scratch
   */
  async rebuildIndexes(progressCallback) {
    console.log('NOTES-SERVICE: rebuildIndexes called');
    
    await this.indexManager.rebuildIndexes(progressCallback);
    if (this.settings.enable_search_enrichment) {
      Object.values(this.indexManager.searchDocuments || {}).forEach((document) => {
        const fullPath = path.join(this.collectionRoot, document.path);
        this.enqueueSearchEnrichmentForNote(
          fullPath,
          document.title,
          document.plainContent,
          { tags: document.tags || [] },
          'rebuild'
        );
      });
    }
    
    const linkStats = this.indexManager.getLinkStats();
    console.log('NOTES-SERVICE: rebuildIndexes completed');
    console.log('NOTES-SERVICE: Rebuilt linkStats summary:', {
      totalNotes: Object.keys(linkStats).length,
      notesWithBacklinks: Object.values(linkStats).filter(s => s.inbound > 0).length,
      notesWithForwardLinks: Object.values(linkStats).filter(s => s.outbound > 0).length
    });
    
    // Validate linkStats after rebuild
    const validation = this.validateLinkStats(linkStats);
    if (!validation.valid) {
      console.error('NOTES-SERVICE: rebuildIndexes validation FAILED:', validation.errors);
    } else {
      console.log('NOTES-SERVICE: rebuildIndexes validation passed');
    }
    
    return true;
  }

  /**
   * Get current link statistics
   */
  getLinkStats() {
    return this.indexManager.getLinkStats();
  }

  async getDiagnostics() {
    const linkStats = this.indexManager.getLinkStats();
    const linkValidation = this.validateLinkStats(linkStats);
    const graphValidation = this.indexManager.validateLinkGraph();
    const titleIndex = this.indexManager.titleIndex || {};
    const contentIndex = this.indexManager.contentIndex || {};
    const noteTokens = this.indexManager.noteTokens || {};
    const forwardLinks = this.indexManager.forwardLinks || {};
    const backLinks = this.indexManager.backLinks || {};
    const taskIndex = this.indexManager.taskIndex || {};
    const noteFreshness = this.indexManager.noteFreshness || {};
    const searchDocuments = this.indexManager.searchDocuments || {};
    const searchPostings = this.indexManager.searchPostings || {};
    const searchChunks = this.indexManager.searchChunks || {};
    const searchEnrichment = this.indexManager.searchEnrichment || {};

    const noteFilenames = await fs.readdir(this.settings.notes_directory);
    const markdownFiles = noteFilenames.filter(name => name.endsWith('.md'));

    const indexFiles = [
      'title_index.json',
      'content_index.json',
      'note_tokens.json',
      'forward_links.json',
      'back_links.json',
      'task_index.json',
      'note_freshness.json',
      'search_documents.json',
      'search_postings.json',
      'search_enrichment.json',
      'search_chunks.json'
    ];

    const files = await Promise.all(indexFiles.map(async (name) => {
      const filePath = path.join(this.settings.indexes_directory, name);
      try {
        const stat = await fs.stat(filePath);
        return {
          name,
          bytes: stat.size
        };
      } catch (error) {
        return {
          name,
          bytes: null
        };
      }
    }));

    return {
      collectionRoot: this.collectionRoot,
      generatedAt: new Date().toISOString(),
      notes: {
        markdownFiles: markdownFiles.length,
        indexedNotes: Object.keys(titleIndex).length,
        virtualNotes: 1,
        pinnedTaskNotes: Object.keys(taskIndex).filter((slug) => {
          const tasks = taskIndex[slug] || [];
          return tasks.some((task) => !task.checked);
        }).length,
        totalTasks: Object.values(taskIndex).reduce((sum, tasks) => sum + tasks.length, 0),
        incompleteTasks: Object.values(taskIndex).reduce(
          (sum, tasks) => sum + tasks.filter((task) => !task.checked).length,
          0
        )
      },
      indexes: {
        titleEntries: Object.keys(titleIndex).length,
        tokenBuckets: Object.keys(contentIndex).length,
        tokenizedNotes: Object.keys(noteTokens).length,
        forwardLinkEntries: Object.keys(forwardLinks).length,
        backLinkEntries: Object.keys(backLinks).length,
        notesWithInboundLinks: Object.values(linkStats).filter((stats) => stats.inbound > 0).length,
        notesWithOutboundLinks: Object.values(linkStats).filter((stats) => stats.outbound > 0).length,
        totalInboundLinks: Object.values(linkStats).reduce((sum, stats) => sum + stats.inbound, 0),
        totalOutboundLinks: Object.values(linkStats).reduce((sum, stats) => sum + stats.outbound, 0),
        taskEntries: Object.keys(taskIndex).length,
        freshnessEntries: Object.keys(noteFreshness).length,
        searchDocuments: Object.keys(searchDocuments).length,
        searchPostingFields: Object.keys(searchPostings).length,
        searchPostingBuckets: Object.values(searchPostings).reduce(
          (sum, postingsByField) => sum + Object.keys(postingsByField || {}).length,
          0
        ),
        searchChunks: Object.keys(searchChunks).length,
        searchEnrichmentEntries: Object.keys(searchEnrichment).length
      },
      validation: {
        linkStats: linkValidation,
        linkGraph: graphValidation
      },
      files
    };
  }

  async toggleTask(sourceRelPath, taskLine, checked) {
    if (!sourceRelPath) {
      throw new Error('Missing source note path');
    }

    const { fullPath } = this.resolveCollectionNotePath(sourceRelPath);
    const { metadata, content } = await this.fileManager.readNote(fullPath);
    const lines = content.split(/\r?\n/);

    if (taskLine < 0 || taskLine >= lines.length) {
      throw new Error('Task reference is out of date');
    }

    const taskPattern = /^(\s*(?:[-*+]|\d+\.)\s+\[)( |x|X)(\]\s+.*)$/;
    const line = lines[taskLine];
    const match = line.match(taskPattern);
    if (!match) {
      throw new Error('Task reference is no longer valid');
    }

    lines[taskLine] = `${match[1]}${checked ? 'x' : ' '}${match[3]}`;
    const nextContent = lines.join('\n');

    await this.fileManager.updateNote(fullPath, nextContent);
    this.indexManager.updateNoteTokensAndLinks(
      fullPath,
      metadata.title || path.basename(fullPath, '.md'),
      nextContent,
      await this.getFileStat(fullPath),
      metadata
    );
    this.indexManager.updateTaskState(fullPath, taskLine, checked);
    await this.indexManager.saveIndexes();
    this.enqueueSearchEnrichmentForNote(
      fullPath,
      metadata.title || path.basename(fullPath, '.md'),
      nextContent,
      metadata,
      'task-toggle'
    );

    return {
      ok: true,
      sourcePath: this.toCollectionRelative(fullPath),
      currentPath: INCOMPLETE_TASKS_PATH,
      linkStats: this.indexManager.getLinkStats(),
      note: this.buildIncompleteTasksNote()
    };
  }

  /**
   * Validate linkStats for completeness and consistency.
   * Checks that all notes have linkStats entries with valid structure.
   * 
   * @param {Object} linkStats - Optional linkStats object to validate. If not provided, uses current linkStats.
   * @returns {{ valid: boolean, errors: string[] }} Validation result
   */
  validateLinkStats(linkStats = null) {
    const errors = [];
    
    // Use provided linkStats or get current linkStats
    const stats = linkStats || this.indexManager.getLinkStats();
    
    // Get all notes from titleIndex
    const allNotes = Object.keys(this.indexManager.titleIndex);
    
    // Check 1: All notes in titleIndex should have linkStats entries
    for (const slug of allNotes) {
      if (!stats[slug]) {
        errors.push(
          `Missing linkStats entry for note: ${slug}`
        );
      }
    }
    
    // Check 2: All linkStats entries should have valid structure
    for (const [slug, stat] of Object.entries(stats)) {
      // Check for required fields
      if (typeof stat.outbound !== 'number') {
        errors.push(
          `Invalid linkStats for ${slug}: outbound field is missing or not a number`
        );
      }
      
      if (!Array.isArray(stat.outboundTo)) {
        errors.push(
          `Invalid linkStats for ${slug}: outboundTo field is missing or not an array`
        );
      }
      
      if (typeof stat.inbound !== 'number') {
        errors.push(
          `Invalid linkStats for ${slug}: inbound field is missing or not a number`
        );
      }
      
      if (!Array.isArray(stat.inboundFrom)) {
        errors.push(
          `Invalid linkStats for ${slug}: inboundFrom field is missing or not an array`
        );
      }
      
      // Check 3: Counts should match array lengths
      if (stat.outbound !== undefined && Array.isArray(stat.outboundTo)) {
        if (stat.outbound !== stat.outboundTo.length) {
          errors.push(
            `Inconsistent linkStats for ${slug}: outbound count (${stat.outbound}) does not match outboundTo array length (${stat.outboundTo.length})`
          );
        }
      }
      
      if (stat.inbound !== undefined && Array.isArray(stat.inboundFrom)) {
        if (stat.inbound !== stat.inboundFrom.length) {
          errors.push(
            `Inconsistent linkStats for ${slug}: inbound count (${stat.inbound}) does not match inboundFrom array length (${stat.inboundFrom.length})`
          );
        }
      }
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * Save an attachment for a note
   */
  async saveAttachment(noteRelPath, fileName, fileBuffer) {
    if (!noteRelPath || !fileName || !fileBuffer) {
      throw new Error('Missing parameters for attachment');
    }

    const noteSlug = path.basename(noteRelPath, '.md');
    this.fileManager.validateAttachmentFilename(fileName);
    
    // Basic size guard (5MB)
    if (fileBuffer.length > 5 * 1024 * 1024) {
      throw new Error('File too large (max 5MB)');
    }
    
    const storedPath = await this.fileManager.saveAttachment(noteSlug, fileBuffer, fileName);
    const relPath = path.relative(this.collectionRoot, storedPath).replace(/\\/g, '/');
    if (this.pdfAttachmentIndex && /\.(pdf|png|jpe?g|webp|bmp)$/i.test(fileName)) void this.refreshPdfAttachments().catch(error => console.warn('Attachment indexing failed:', error.message));
    const fileUrl = 'file:///' + storedPath.replace(/\\/g, '/').replace(/^([A-Za-z]):\//, (m, d) => d.toUpperCase() + ':/');

    return { path: relPath, fileUrl };
  }

  /**
   * List attachments for a note
   */
  async listAttachments(noteRelPath) {
    if (!noteRelPath) return [];
    
    const noteSlug = path.basename(noteRelPath, '.md');
    const files = await this.fileManager.listAttachments(noteSlug);
    
    return files.map(f => {
      const fullPath = path.join(this.fileManager.settings.attachments_directory, noteSlug, f);
      const relPath = path.relative(this.collectionRoot, fullPath).replace(/\\/g, '/');
      const fileUrl = 'file:///' + fullPath.replace(/\\/g, '/').replace(/^([A-Za-z]):\//, (m, d) => d.toUpperCase() + ':/');
      return { name: f, path: relPath, fileUrl };
    });
  }

  /**
   * Get internal state for testing purposes
   */
  _getInternalState() {
    return {
      titleIndex: this.indexManager.titleIndex,
      contentIndex: this.indexManager.contentIndex,
      noteTokens: this.indexManager.noteTokens,
      noteFreshness: this.indexManager.noteFreshness,
      searchDocuments: this.indexManager.searchDocuments,
      searchPostings: this.indexManager.searchPostings,
      searchEnrichment: this.indexManager.searchEnrichment,
      searchChunks: this.indexManager.searchChunks,
      linkGraph: this.indexManager.linkGraph,
      taskIndex: this.indexManager.taskIndex
    };
  }

  _flushSearchEnrichmentQueue() {
    return this.searchEnrichmentManager.flush();
  }

  /**
   * Handle external file changes (useful for file watchers)
   */
  async handleExternalFileChange(filePath, changeType = 'change') {
    const slug = path.basename(filePath, '.md');
    console.log(`NOTES-SERVICE: handleExternalFileChange called for ${slug}, changeType: ${changeType}`);
    
    try {
      if (changeType === 'unlink') {
        console.log(`NOTES-SERVICE: Removing ${slug} from indexes due to external deletion`);
        this.indexManager.removeFromIndex(filePath);
        await this.indexManager.saveIndexes();
        
        console.log(`NOTES-SERVICE: handleExternalFileChange completed for ${slug} (removed)`);
        return { removed: true };
      } else {
        // add or change
        console.log(`NOTES-SERVICE: Updating indexes for ${slug} due to external ${changeType}`);

        const snapshot = await this.getExternalFileSnapshot(filePath);
        if (snapshot.skip) {
          if (snapshot.detailed) {
            this.indexManager.noteFreshness[slug] = snapshot.detailed;
            await this.indexManager.saveIndexes();
          }
          console.log(`NOTES-SERVICE: Skipping external ${changeType} for ${slug}; freshness metadata is unchanged`);
          return {
            skipped: true,
            reason: snapshot.detailed ? 'unchanged-content-hash' : 'unchanged-freshness'
          };
        }

        const { metadata, content, stat } = snapshot.metadata
          ? snapshot
          : {
              ...(await this.fileManager.readNote(filePath)),
              stat: snapshot.stat
            };
        this.indexManager.removeFromIndex(filePath); // safe even if not present
        this.indexManager.addToIndex(filePath, metadata.title || path.basename(filePath, '.md'), content, stat, metadata);
        this.indexManager.updateLinksForNote(filePath, content);
        this.indexManager.updateTasksForNote(filePath, content);
        await this.indexManager.saveIndexes();
        this.enqueueSearchEnrichmentForNote(
          filePath,
          metadata.title || path.basename(filePath, '.md'),
          content,
          metadata,
          `external-${changeType}`
        );
        
        const linkStats = this.indexManager.getLinkStats();
        console.log(`NOTES-SERVICE: handleExternalFileChange completed for ${slug} (updated)`);
        console.log(`NOTES-SERVICE: Updated ${slug} linkStats:`, linkStats[slug]);
        
        return { updated: true, linkStats };
      }
    } catch (e) {
      // File might not be readable, ignore
      console.error(`NOTES-SERVICE: handleExternalFileChange error for ${slug}:`, e.message);
      return { error: e.message };
    }
  }
}

module.exports = NotesService;
