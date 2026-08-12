const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const { validateLogseqImportSourceShape } = require('./logseqImport');

const LEGACY_USER_DATA_FOLDER = 'notes-at-work-copilot';

/**
 * ConfigManager - Handles application configuration including
 * multiple note collections and most recently used (MRU) list
 */
class ConfigManager {
  constructor(configPath = null) {
    // Determine config path - use provided path or try to get from Electron app
    if (configPath) {
      this.configPath = configPath;
    } else {
      try {
        const { app } = require('electron');
        this.configPath = path.join(app.getPath('userData'), 'config.json');
        const legacyConfigPath = path.join(app.getPath('appData'), LEGACY_USER_DATA_FOLDER, 'config.json');
        if (!fsSync.existsSync(this.configPath) && fsSync.existsSync(legacyConfigPath)) {
          this.configPath = legacyConfigPath;
        }
      } catch (error) {
        // Fallback for testing or non-Electron environments
        const fallbackDir = path.join(os.homedir(), '.notes-at-work');
        this.configPath = path.join(fallbackDir, 'config.json');
      }
    }
    
    this.config = {
      currentCollection: null,
      recentCollections: [],
      maxRecentCollections: 10
    };
  }

  /**
   * Load configuration from disk
   */
  async loadConfig() {
    try {
      const configData = await fs.readFile(this.configPath, 'utf8');
      this.config = { ...this.config, ...JSON.parse(configData) };
    } catch (error) {
      // Config file doesn't exist or is corrupted, use defaults
      console.log('Config file not found or corrupted, using defaults');
    }
    return this.config;
  }

  /**
   * Save configuration to disk
   */
  async saveConfig() {
    try {
      // Ensure config directory exists
      const configDir = path.dirname(this.configPath);
      await fs.mkdir(configDir, { recursive: true });
      
      await fs.writeFile(this.configPath, JSON.stringify(this.config, null, 2));
    } catch (error) {
      console.error('Failed to save config:', error);
      throw error;
    }
  }

  async countMarkdownFilesRecursive(folderPath) {
    const entries = await fs.readdir(folderPath, { withFileTypes: true });
    let count = 0;

    for (const entry of entries) {
      const fullPath = path.join(folderPath, entry.name);
      if (entry.isDirectory()) {
        count += await this.countMarkdownFilesRecursive(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        count += 1;
      }
    }

    return count;
  }

  /**
   * Validate that a folder is a valid notes collection
   * @param {string} folderPath - Path to the folder to validate
   * @returns {object} Validation result with success flag and error message if any
   */
  async validateCollection(folderPath) {
    try {
      const stats = await fs.stat(folderPath);
      if (!stats.isDirectory()) {
        return { 
          valid: false, 
          error: 'Selected path is not a directory' 
        };
      }

      const items = await fs.readdir(folderPath);
      
      // Check if folder is empty (valid - we can initialize it)
      if (items.length === 0) {
        return { 
          valid: true, 
          isEmpty: true, 
          message: 'Empty folder - will be initialized as a new collection' 
        };
      }

      // Check if it has a 'notes' subfolder or 'data/notes' subfolder
      const notesPath = path.join(folderPath, 'notes');
      const dataNotesPath = path.join(folderPath, 'data', 'notes');
      
      // Try data/notes first (our preferred structure)
      try {
        const dataNotesStats = await fs.stat(dataNotesPath);
        if (dataNotesStats.isDirectory()) {
          const noteCount = await this.countMarkdownFilesRecursive(dataNotesPath);
          
          return { 
            valid: true, 
            hasNotes: true, 
            noteCount,
            message: `Valid collection with ${noteCount} notes` 
          };
        }
      } catch (error) {
        // data/notes doesn't exist, try notes subfolder
      }
      
      // Try notes subfolder
      try {
        const notesStats = await fs.stat(notesPath);
        if (notesStats.isDirectory()) {
          const noteCount = await this.countMarkdownFilesRecursive(notesPath);
          
          return { 
            valid: true, 
            hasNotes: true, 
            noteCount,
            message: `Valid collection with ${noteCount} notes` 
          };
        }
      } catch (error) {
        // No notes subfolder, check for .md files in root
      }
      
      // Check for .md files in root
      const mdFiles = items.filter(item => item.endsWith('.md'));
      if (mdFiles.length > 0) {
        return { 
          valid: true, 
          hasRootNotes: true, 
          noteCount: mdFiles.length,
          message: `Valid collection with ${mdFiles.length} notes in root folder` 
        };
      }

      // Check if folder has some other structure that might conflict
      const hasConflictingFiles = items.some(item => 
        !item.startsWith('.') && // Ignore hidden files
        !['data', 'notes', 'attachments', 'indexes'].includes(item) // Allow our expected folders
      );

      if (hasConflictingFiles) {
        return { 
          valid: false, 
          error: 'Folder contains files that may conflict with notes collection structure' 
        };
      }

      // Empty or only has our expected folders
      return { 
        valid: true, 
        isEmpty: true, 
        message: 'Folder can be used as a notes collection' 
      };

    } catch (error) {
      return { 
        valid: false, 
        error: `Cannot access folder: ${error.message}` 
      };
    }
  }

  /**
   * Validate a Logseq source folder for one-way note import.
   * @param {string} folderPath
   * @returns {object}
   */
  async validateLogseqImportSource(folderPath) {
    try {
      const stat = await fs.stat(folderPath);
      const entries = await fs.readdir(folderPath, { withFileTypes: true });
      return validateLogseqImportSourceShape(folderPath, stat, entries);
    } catch (error) {
      return {
        valid: false,
        error: `Cannot access folder: ${error.message}`
      };
    }
  }

  /**
   * Set the current collection and add it to MRU list
   * @param {string} collectionPath - Path to the collection
   */
  async setCurrentCollection(collectionPath) {
    const validation = await this.validateCollection(collectionPath);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    this.config.currentCollection = collectionPath;
    this.addToRecentCollections(collectionPath);
    await this.saveConfig();
    
    return validation;
  }

  /**
   * Add a collection to the MRU list
   * @param {string} collectionPath - Path to the collection
   */
  addToRecentCollections(collectionPath) {
    // Remove if already exists
    this.config.recentCollections = this.config.recentCollections.filter(
      path => path !== collectionPath
    );
    
    // Add to beginning
    this.config.recentCollections.unshift(collectionPath);
    
    // Limit to max size
    if (this.config.recentCollections.length > this.config.maxRecentCollections) {
      this.config.recentCollections = this.config.recentCollections.slice(
        0, 
        this.config.maxRecentCollections
      );
    }
  }

  /**
   * Get the current collection path
   */
  getCurrentCollection() {
    return this.config.currentCollection;
  }

  /**
   * Get the list of recent collections
   */
  getRecentCollections() {
    return this.config.recentCollections;
  }

  /**
   * Remove a collection from the recent list (if it no longer exists)
   * @param {string} collectionPath - Path to remove
   */
  async removeFromRecentCollections(collectionPath) {
    this.config.recentCollections = this.config.recentCollections.filter(
      path => path !== collectionPath
    );
    await this.saveConfig();
  }

  /**
   * Initialize a folder as a notes collection
   * @param {string} folderPath - Path to initialize
   */
  async initializeCollection(folderPath) {
    const validation = await this.validateCollection(folderPath);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    // Create the necessary directory structure
    const notesDir = path.join(folderPath, 'data', 'notes');
    const indexesDir = path.join(folderPath, 'data', 'indexes');
    const attachmentsDir = path.join(folderPath, 'data', 'attachments');
    const historyDir = path.join(folderPath, 'data', 'history');

    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    await fs.mkdir(attachmentsDir, { recursive: true });
    await fs.mkdir(historyDir, { recursive: true });

    // If there are .md files in root, move them to notes folder
    if (validation.hasRootNotes) {
      const items = await fs.readdir(folderPath);
      const mdFiles = items.filter(item => item.endsWith('.md'));
      
      for (const mdFile of mdFiles) {
        const sourcePath = path.join(folderPath, mdFile);
        const destPath = path.join(notesDir, mdFile);
        await fs.rename(sourcePath, destPath);
      }
    }

    return {
      initialized: true,
      notesPath: notesDir,
      indexesPath: indexesDir,
      attachmentsPath: attachmentsDir,
      historyPath: historyDir
    };
  }

  /**
   * Get the paths for a collection
   * @param {string} collectionPath - Base path of the collection
   */
  getCollectionPaths(collectionPath) {
    const dataNotesPath = path.join(collectionPath, 'data', 'notes');
    const notesPath = path.join(collectionPath, 'notes');
    let notesDirectory = dataNotesPath;

    if (fsSync.existsSync(dataNotesPath)) {
      notesDirectory = dataNotesPath;
    } else if (fsSync.existsSync(notesPath)) {
      notesDirectory = notesPath;
    } else {
      notesDirectory = collectionPath;
    }

    return {
      notes_directory: notesDirectory,
      indexes_directory: path.join(collectionPath, 'data', 'indexes'),
      attachments_directory: path.join(collectionPath, 'data', 'attachments'),
      history_directory: path.join(collectionPath, 'data', 'history'),
      collection_root: collectionPath
    };
  }
}

module.exports = ConfigManager;
