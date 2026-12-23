const fs = require('fs').promises;
const path = require('path');
const yaml = require('js-yaml');

class FileManager {
  constructor(settings) {
    this.settings = Object.assign({
      notes_directory: path.join(process.cwd(), 'data', 'notes'),
      attachments_directory: path.join(process.cwd(), 'data', 'attachments')
    }, settings || {});
  }

  async ensureDirs() {
    await fs.mkdir(this.settings.notes_directory, { recursive: true });
    await fs.mkdir(this.settings.attachments_directory, { recursive: true });
  }

  serializeFrontmatter(metadata = {}) {
    return yaml.dump(metadata, {
      lineWidth: -1,
      noRefs: true
    }).trimEnd();
  }

  serializeNote(metadata = {}, content = '') {
    const frontLines = this.serializeFrontmatter(metadata);
    const finalContent = content || '';
    return `---\n${frontLines}\n---\n${finalContent}`;
  }

  parseNote(raw) {
    const source = String(raw || '');
    let metadata = {};
    let content = source;
    if (source.startsWith('---')) {
      const end = source.indexOf('\n---', 3);
      if (end !== -1) {
        const yamlText = source.substring(3, end + 1);
        try {
          metadata = yaml.load(yamlText) || {};
          content = source.substring(end + 5);
        } catch (e) {
          metadata = {};
        }
      }
    }
    return { metadata, content };
  }

  isRetryableReplaceError(error) {
    return ['EPERM', 'EBUSY', 'EACCES'].includes(error?.code);
  }

  async delay(ms) {
    await new Promise(resolve => setTimeout(resolve, ms));
  }

  async writeFileSafely(filepath, content) {
    const dir = path.dirname(filepath);
    const suffix = `${process.pid || 'pid'}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const tmp = path.join(dir, `.tmp-${suffix}`);

    try {
      await fs.writeFile(tmp, content, 'utf8');
      try {
        await fs.rename(tmp, filepath);
        return;
      } catch (error) {
        if (!this.isRetryableReplaceError(error)) {
          throw error;
        }
      }

      let lastError = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          await fs.copyFile(tmp, filepath);
          return;
        } catch (error) {
          lastError = error;
          if (!this.isRetryableReplaceError(error) || attempt === 3) {
            throw error;
          }
          await this.delay(50 * (attempt + 1));
        }
      }
      if (lastError) {
        throw lastError;
      }
    } finally {
      await this.cleanupTempFile(tmp);
    }
  }

  async cleanupTempFile(filepath) {
    try {
      await fs.unlink(filepath);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
  }

  validateAttachmentPathSegment(value, label) {
    if (typeof value !== 'string' || !value || value === '.' || value === '..') {
      throw new Error(`${label} must be a safe plain filename`);
    }
    if (
      value.includes('\0') ||
      /[\\/]/.test(value) ||
      /[\x00-\x1f\x7f]/.test(value) ||
      /[. ]$/.test(value) ||
      path.isAbsolute(value)
    ) {
      throw new Error(`${label} must be a safe plain filename`);
    }

    const windowsStem = value.split('.', 1)[0];
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(windowsStem)) {
      throw new Error(`${label} uses an unsafe reserved filename`);
    }
    return value;
  }

  validateAttachmentFilename(filename) {
    return this.validateAttachmentPathSegment(filename, 'Attachment filename');
  }

  async createNote(title, content) {
    await this.ensureDirs();
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const filename = `${slug}.md`;
    const filepath = path.join(this.settings.notes_directory, filename);
    const now = new Date().toISOString();
    const metadata = {
      title,
      created_at: now,
      updated_at: now
    };
    const finalContent = content.trim() ? content.trim() : '';
    await fs.writeFile(filepath, this.serializeNote(metadata, finalContent ? `\n${finalContent}` : ''), { encoding: 'utf8' });
    return filepath;
  }

  async createNoteWithSlug(title, slug, content='') {
    await this.ensureDirs();
    const filename = `${slug}.md`;
    const filepath = path.join(this.settings.notes_directory, filename);
    const now = new Date().toISOString();
    const metadata = {
      title,
      created_at: now,
      updated_at: now
    };
    const finalContent = content.trim() ? content.trim() : '';
    await fs.writeFile(filepath, this.serializeNote(metadata, finalContent ? `\n${finalContent}` : ''), 'utf8');
    return filepath;
  }

  async readNote(filepath) {
    const raw = await this.readRawNote(filepath);
    return this.parseNote(raw);
  }

  async readRawNote(filepath) {
    return fs.readFile(filepath, 'utf8');
  }

  async updateNote(filepath, newContent) {
    // Expect newContent to be raw markdown body (without frontmatter)
    // Read existing metadata and update updated_at
    let metadata = { title: path.basename(filepath, '.md') };
    try {
      const existing = await this.readNote(filepath);
      metadata = existing.metadata || metadata;
    } catch (e) { /* file may not exist */ }
    metadata.updated_at = new Date().toISOString();
    const finalContent = newContent; // Don't trim trailing spaces
    await this.writeFileSafely(filepath, this.serializeNote(metadata, finalContent));
  }

  async updateNoteMetadata(filepath, metadata, content) {
    metadata.updated_at = new Date().toISOString();
    await this.writeFileSafely(filepath, this.serializeNote(metadata, content || ''));
  }

  async createNoteFromMetadata(filepath, metadata, content) {
    await this.ensureDirs();
    metadata.updated_at = new Date().toISOString();
    if (!metadata.created_at) {
      metadata.created_at = metadata.updated_at;
    }
    const finalContent = content || '';
    await fs.writeFile(filepath, this.serializeNote(metadata, finalContent), 'utf8');
    return filepath;
  }

  async writeRawNote(filepath, rawContent) {
    await this.writeFileSafely(filepath, String(rawContent || ''));
  }

  async moveAttachments(oldSlug, newSlug) {
    const oldDir = path.join(this.settings.attachments_directory, oldSlug);
    const newDir = path.join(this.settings.attachments_directory, newSlug);
    
    try {
      // Check if old attachments directory exists
      await fs.access(oldDir);
      
      // Create new directory and move files
      await fs.mkdir(newDir, { recursive: true });
      const files = await fs.readdir(oldDir);
      
      for (const file of files) {
        const oldFile = path.join(oldDir, file);
        const newFile = path.join(newDir, file);
        await fs.rename(oldFile, newFile);
      }
      
      // Remove old directory
      await fs.rmdir(oldDir);
    } catch (e) {
      // Old directory doesn't exist or is empty, nothing to move
    }
  }

  async deleteNote(filepath) {
    await fs.unlink(filepath);
  }

  async deleteAttachments(noteSlug) {
    const dir = path.join(this.settings.attachments_directory, noteSlug);
    
    try {
      // Check if directory exists
      await fs.access(dir);
      
      // Delete directory and all its contents recursively
      await fs.rm(dir, { recursive: true, force: true });
      
      return { ok: true };
    } catch (e) {
      // Directory doesn't exist - this is not an error
      if (e.code === 'ENOENT') {
        return { ok: true };
      }
      
      // Other errors should be reported
      return { ok: false, error: e.message };
    }
  }

  async saveAttachment(noteSlug, fileBuffer, filename) {
    const safeNoteSlug = this.validateAttachmentPathSegment(noteSlug, 'Attachment note slug');
    const safeFilename = this.validateAttachmentFilename(filename);
    const attachmentsRoot = path.resolve(this.settings.attachments_directory);
    const dir = path.resolve(attachmentsRoot, safeNoteSlug);
    const filepath = path.resolve(dir, safeFilename);
    const relative = path.relative(dir, filepath);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error('Attachment filename resolves outside the note attachment directory');
    }
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(filepath, fileBuffer);
    return filepath;
  }

  async listAttachments(noteSlug) {
    const dir = path.join(this.settings.attachments_directory, noteSlug);
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      return entries.filter(e => e.isFile()).map(e => e.name);
    } catch (e) {
      return [];
    }
  }
}

module.exports = FileManager;
