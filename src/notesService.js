const FileManager = require('./fileManager');
const IndexManager = require('./indexManager');
const SearchManager = require('./searchManager');
const SlugManager = require('./slugManager');
const path = require('path');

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
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    }, settings);

    this.fileManager = new FileManager({
      notes_directory: this.settings.notes_directory,
      attachments_directory: this.settings.attachments_directory
    });
    
    this.indexManager = new IndexManager({
      notes_directory: this.settings.notes_directory,
      indexes_directory: this.settings.indexes_directory
    });
    
    this.searchManager = new SearchManager(this.indexManager);
    
    this.slugManager = new SlugManager(this.settings.notes_directory);
  }

  /**
   * Initialize the service by loading existing indexes
   */
  async initialize() {
    await this.indexManager.loadIndexes();
    // Persist any structural repairs to link graph
    await this.indexManager.saveIndexes();
  }

  /**
   * List all notes with their metadata and link statistics
   */
  async listNotes() {
    const notes = Object.entries(this.indexManager.titleIndex).map(([slug, relPath]) => ({ 
      slug, 
      path: relPath 
    }));
    
    return {
      notes,
      linkStats: this.indexManager.getLinkStats()
    };
  }

  /**
   * Read a note by its relative path
   */
  async readNote(relPath) {
    const fullPath = path.join(process.cwd(), relPath);
    return await this.fileManager.readNote(fullPath);
  }

  /**
   * Create a new note with automatic slug generation
   */
  async createNote(title, content = '') {
    const slug = await this.slugManager.ensureUniqueSlug(this.slugManager.slugify(title));
    const filepath = await this.fileManager.createNoteWithSlug(title, slug, content);
    
    // Update indexes after creating the note
    await this.rebuildIndexes();
    
    const relPath = filepath.replace(/\\/g, '/').replace(process.cwd().replace(/\\/g, '/') + '/', '');
    
    return {
      slug,
      path: relPath,
      linkStats: this.indexManager.getLinkStats()
    };
  }

  /**
   * Create a note with a specific slug (useful for testing)
   */
  async createNoteWithSlug(title, slug, content = '') {
    const filepath = await this.fileManager.createNoteWithSlug(title, slug, content);
    
    // Read the note back to get its parsed content
    const { metadata, content: parsedContent } = await this.fileManager.readNote(filepath);
    
    // Update indexes immediately
    this.indexManager.addToIndex(filepath, metadata.title || title, parsedContent);
    this.indexManager.updateLinksForNote(filepath, parsedContent);
    await this.indexManager.saveIndexes();
    
    const relPath = filepath.replace(/\\/g, '/').replace(process.cwd().replace(/\\/g, '/') + '/', '');
    
    return {
      slug,
      path: relPath,
      fullPath: filepath,
      linkStats: this.indexManager.getLinkStats()
    };
  }

  /**
   * Update an existing note's content
   */
  async updateNote(relPath, bodyContent) {
    const fullPath = path.join(process.cwd(), relPath);
    const slug = path.basename(fullPath, '.md');
    
    console.log(`NOTES-SERVICE: updateNote called for ${slug}`);
    console.log(`NOTES-SERVICE: BEFORE update - ${slug} backlinks:`, this.indexManager.backLinks[slug]);
    console.log(`NOTES-SERVICE: BEFORE update - ${slug} linkStats:`, this.indexManager.getLinkStats()[slug]);
    
    // Update the file
    await this.fileManager.updateNote(fullPath, bodyContent);
    
    // Read back to get the updated metadata and content
    const { metadata, content } = await this.fileManager.readNote(fullPath);
    
    console.log(`NOTES-SERVICE: About to call updateNoteTokensAndLinks for ${slug}`);
    
    // Update indexes incrementally
    this.indexManager.updateNoteTokensAndLinks(
      fullPath, 
      metadata.title || path.basename(fullPath, '.md'), 
      content
    );
    
    console.log(`NOTES-SERVICE: AFTER updateNoteTokensAndLinks - ${slug} backlinks:`, this.indexManager.backLinks[slug]);
    console.log(`NOTES-SERVICE: AFTER updateNoteTokensAndLinks - ${slug} linkStats:`, this.indexManager.getLinkStats()[slug]);
    
    await this.indexManager.saveIndexes();
    
    const finalLinkStats = this.indexManager.getLinkStats();
    console.log(`NOTES-SERVICE: FINAL - ${slug} linkStats:`, finalLinkStats[slug]);
    
    return {
      ok: true,
      linkStats: finalLinkStats
    };
  }

  /**
   * Delete a note and update indexes
   */
  async deleteNote(relPath) {
    const fullPath = path.join(process.cwd(), relPath);
    
    // Remove from indexes first
    this.indexManager.removeFromIndex(fullPath);
    
    // Delete the file
    await this.fileManager.deleteNote(fullPath);
    
    // Save updated indexes
    await this.indexManager.saveIndexes();
    
    return {
      ok: true,
      linkStats: this.indexManager.getLinkStats()
    };
  }

  /**
   * Search notes by query
   */
  async search(query) {
    return this.searchManager.search(query);
  }

  /**
   * Rebuild all indexes from scratch
   */
  async rebuildIndexes(progressCallback) {
    await this.indexManager.rebuildIndexes(progressCallback);
    return true;
  }

  /**
   * Get current link statistics
   */
  getLinkStats() {
    return this.indexManager.getLinkStats();
  }

  /**
   * Save an attachment for a note
   */
  async saveAttachment(noteRelPath, fileName, fileBuffer) {
    if (!noteRelPath || !fileName || !fileBuffer) {
      throw new Error('Missing parameters for attachment');
    }

    const noteSlug = path.basename(noteRelPath, '.md');
    
    // Basic size guard (5MB)
    if (fileBuffer.length > 5 * 1024 * 1024) {
      throw new Error('File too large (max 5MB)');
    }
    
    const storedPath = await this.fileManager.saveAttachment(noteSlug, fileBuffer, fileName);
    const relPath = storedPath.replace(/\\/g, '/').replace(process.cwd().replace(/\\/g, '/') + '/', '');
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
      const relPath = fullPath.replace(/\\/g, '/').replace(process.cwd().replace(/\\/g, '/') + '/', '');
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
      linkGraph: this.indexManager.linkGraph
    };
  }

  /**
   * Handle external file changes (useful for file watchers)
   */
  async handleExternalFileChange(filePath, changeType = 'change') {
    try {
      if (changeType === 'unlink') {
        this.indexManager.removeFromIndex(filePath);
        await this.indexManager.saveIndexes();
        return { removed: true };
      } else {
        // add or change
        const { metadata, content } = await this.fileManager.readNote(filePath);
        this.indexManager.removeFromIndex(filePath); // safe even if not present
        this.indexManager.addToIndex(filePath, metadata.title || path.basename(filePath, '.md'), content);
        this.indexManager.updateLinksForNote(filePath, content);
        await this.indexManager.saveIndexes();
        return { updated: true, linkStats: this.indexManager.getLinkStats() };
      }
    } catch (e) {
      // File might not be readable, ignore
      return { error: e.message };
    }
  }
}

module.exports = NotesService;
