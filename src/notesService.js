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
    
    // Calculate collection root from notes_directory by going up 2 levels (from data/notes to root)
    this.collectionRoot = path.dirname(path.dirname(this.settings.notes_directory));

    this.fileManager = new FileManager({
      notes_directory: this.settings.notes_directory,
      attachments_directory: this.settings.attachments_directory
    });
    
    this.indexManager = new IndexManager({
      notes_directory: this.settings.notes_directory,
      indexes_directory: this.settings.indexes_directory,
      collection_root: this.collectionRoot
    });
    
    this.searchManager = new SearchManager(this.indexManager);
    
    this.slugManager = new SlugManager(this.settings.notes_directory);
  }

  /**
   * Initialize the service by loading existing indexes
   */
  async initialize() {
    await this.indexManager.loadIndexes();
    
    // Validate indexes after loading
    const validation = this.indexManager.validateLinkGraph();
    console.log('NOTES-SERVICE: Link graph validation after loading:', validation);
    
    if (!validation.valid) {
      console.error('NOTES-SERVICE: Link graph validation FAILED after loading indexes');
      console.error('NOTES-SERVICE: Validation errors:', validation.errors);
      
      // Attempt repair by rebuilding indexes
      console.log('NOTES-SERVICE: Attempting to repair by rebuilding indexes...');
      try {
        await this.indexManager.rebuildIndexes();
        
        // Validate again after rebuild
        const rebuildValidation = this.indexManager.validateLinkGraph();
        console.log('NOTES-SERVICE: Link graph validation after rebuild:', rebuildValidation);
        
        if (rebuildValidation.valid) {
          console.log('NOTES-SERVICE: Repair successful, indexes rebuilt and validated');
        } else {
          console.error('NOTES-SERVICE: Repair failed, validation still failing after rebuild:', rebuildValidation.errors);
        }
      } catch (repairError) {
        console.error('NOTES-SERVICE: Repair attempt failed with error:', repairError);
      }
    } else {
      console.log('NOTES-SERVICE: Link graph validation passed');
    }
    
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
    // If relPath is already absolute, use it directly, otherwise resolve relative to collection root
    const fullPath = path.isAbsolute(relPath) ? relPath : path.join(this.collectionRoot, relPath);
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
    
    const relPath = path.relative(this.collectionRoot, filepath).replace(/\\/g, '/');
    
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
    
    const relPath = path.relative(this.collectionRoot, filepath).replace(/\\/g, '/');
    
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
    // If relPath is already absolute, use it directly, otherwise resolve relative to collection root
    const fullPath = path.isAbsolute(relPath) ? relPath : path.join(this.collectionRoot, relPath);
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
    
    // Validate linkStats before returning to frontend
    const validation = this.validateLinkStats(finalLinkStats);
    console.log(`NOTES-SERVICE: LinkStats validation result:`, validation);
    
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
      linkStats: finalLinkStats
    };
  }

  /**
   * Rename a note and update all backlinks
   */
  async renameNote(relPath, newTitle) {
    // If relPath is already absolute, use it directly, otherwise resolve relative to collection root
    const oldFullPath = path.isAbsolute(relPath) ? relPath : path.join(this.collectionRoot, relPath);
    const oldSlug = path.basename(oldFullPath, '.md');
    const potentialNewSlug = this.slugManager.slugify(newTitle);
    
    // If the potential slug is the same as current, just update title
    if (potentialNewSlug === oldSlug) {
      const { metadata, content } = await this.fileManager.readNote(oldFullPath);
      metadata.title = newTitle;
      await this.fileManager.updateNoteMetadata(oldFullPath, metadata, content);
      
      // Update title index (path stays the same)
      this.indexManager.titleIndex[oldSlug] = path.relative(process.cwd(), oldFullPath).replace(/\\/g, '/');
      await this.indexManager.saveIndexes();
      
      return {
        ok: true,
        oldSlug,
        newSlug: oldSlug, // Same slug
        newPath: relPath, // Same path
        linkStats: this.indexManager.getLinkStats()
      };
    }
    
    // Different slug needed, ensure it's unique
    const newSlug = await this.slugManager.ensureUniqueSlug(potentialNewSlug);
    
    // Read the current note
    const { metadata, content } = await this.fileManager.readNote(oldFullPath);
    
    // Create new file with new slug and updated title
    const newFilename = `${newSlug}.md`;
    const newFullPath = path.join(path.dirname(oldFullPath), newFilename);
    const newRelPath = path.relative(process.cwd(), newFullPath).replace(/\\/g, '/');
    
    metadata.title = newTitle;
    await this.fileManager.createNoteFromMetadata(newFullPath, metadata, content);
    
    // Update all notes that link to the old slug
    const linkStats = this.indexManager.getLinkStats();
    const backlinks = linkStats[oldSlug]?.inboundFrom || [];
    
    console.log(`NOTES-SERVICE: Renaming ${oldSlug} to ${newSlug}, updating ${backlinks.length} backlinks`);
    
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
          console.log(`NOTES-SERVICE: Updating backlink in ${backlinkSlug}`);
          await this.fileManager.updateNote(backlinkFullPath, updatedContent);
          
          // Update the backlink note's indexes
          this.indexManager.updateNoteTokensAndLinks(backlinkFullPath, blMetadata.title || backlinkSlug, updatedContent);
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
    this.indexManager.addToIndex(newFullPath, metadata.title || newTitle, updatedContent);
    this.indexManager.updateLinksForNote(newFullPath, updatedContent);
    
    // Move attachments if they exist
    await this.fileManager.moveAttachments(oldSlug, newSlug);
    
    // Save updated indexes
    await this.indexManager.saveIndexes();
    
    return {
      ok: true,
      oldSlug,
      newSlug,
      newPath: newRelPath,
      linkStats: this.indexManager.getLinkStats()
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
          // Update the note's indexes with the new content
          this.indexManager.updateNoteTokensAndLinks(fullPath, metadata.title || slug, updatedContent);
        }
      }
    }
  }

  /**
   * Delete a note and update indexes
   */
  async deleteNote(relPath) {
    // If relPath is already absolute, use it directly, otherwise resolve relative to collection root
    const fullPath = path.isAbsolute(relPath) ? relPath : path.join(this.collectionRoot, relPath);
    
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
    
    // Basic size guard (5MB)
    if (fileBuffer.length > 5 * 1024 * 1024) {
      throw new Error('File too large (max 5MB)');
    }
    
    const storedPath = await this.fileManager.saveAttachment(noteSlug, fileBuffer, fileName);
    const relPath = path.relative(this.collectionRoot, storedPath).replace(/\\/g, '/');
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
