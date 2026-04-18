const fs = require('fs').promises;
const path = require('path');

class RevisionStore {
  constructor(settings = {}) {
    this.settings = Object.assign({
      history_directory: path.join(process.cwd(), 'data', 'history')
    }, settings || {});
  }

  async ensureDir(dirPath = this.settings.history_directory) {
    await fs.mkdir(dirPath, { recursive: true });
  }

  sanitizeRelativePath(relPath) {
    return String(relPath || '')
      .replace(/\\/g, '/')
      .split('/')
      .filter(segment => segment && segment !== '.' && segment !== '..');
  }

  getNoteHistoryDir(relPath) {
    const segments = this.sanitizeRelativePath(relPath);
    if (segments.length === 0) {
      return this.settings.history_directory;
    }

    const fileName = segments.pop();
    const stem = String(fileName || 'note').replace(/\.md$/i, '');
    return path.join(this.settings.history_directory, ...segments, stem);
  }

  buildRevisionId(createdAt = new Date().toISOString()) {
    const compactTime = String(createdAt || '')
      .replace(/[:.]/g, '-')
      .replace(/[^0-9TZ-]/g, '');
    const suffix = Math.random().toString(16).slice(2, 10);
    return `${compactTime}-${suffix}`;
  }

  getRevisionFilePath(relPath, revisionId) {
    return path.join(this.getNoteHistoryDir(relPath), `${revisionId}.json`);
  }

  buildRevisionPreview(content) {
    const normalized = String(content || '').replace(/\s+/g, ' ').trim();
    if (!normalized) return '';
    return normalized.length > 160 ? `${normalized.slice(0, 160)}...` : normalized;
  }

  createRevisionRecord(relPath, snapshot = {}, options = {}) {
    const createdAt = options.createdAt || new Date().toISOString();
    const revisionId = options.revisionId || this.buildRevisionId(createdAt);
    const metadata = snapshot.metadata || {};
    const content = String(snapshot.content || '');
    const raw = String(snapshot.raw || '');

    return {
      revisionId,
      relPath,
      createdAt,
      reason: options.reason || 'update',
      title: metadata.title || options.title || path.basename(relPath, '.md'),
      metadata,
      content,
      raw,
      preview: this.buildRevisionPreview(content),
      byteSize: Buffer.byteLength(raw, 'utf8')
    };
  }

  async createRevision(relPath, snapshot = {}, options = {}) {
    const record = this.createRevisionRecord(relPath, snapshot, options);
    const historyDir = this.getNoteHistoryDir(relPath);
    await this.ensureDir(historyDir);
    await fs.writeFile(
      this.getRevisionFilePath(relPath, record.revisionId),
      JSON.stringify(record, null, 2),
      'utf8'
    );
    return record;
  }

  async listRevisions(relPath) {
    const historyDir = this.getNoteHistoryDir(relPath);
    try {
      const entries = await fs.readdir(historyDir, { withFileTypes: true });
      const revisions = await Promise.all(
        entries
          .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
          .map(async (entry) => {
            const raw = await fs.readFile(path.join(historyDir, entry.name), 'utf8');
            const record = JSON.parse(raw);
            return {
              revisionId: record.revisionId,
              createdAt: record.createdAt,
              reason: record.reason || 'update',
              title: record.title || path.basename(relPath, '.md'),
              preview: record.preview || this.buildRevisionPreview(record.content),
              byteSize: Number(record.byteSize || Buffer.byteLength(String(record.raw || ''), 'utf8'))
            };
          })
      );

      return revisions.sort((left, right) => {
        const leftTime = Date.parse(left.createdAt || 0);
        const rightTime = Date.parse(right.createdAt || 0);
        return rightTime - leftTime;
      });
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  async readRevision(relPath, revisionId) {
    const filePath = this.getRevisionFilePath(relPath, revisionId);
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  }
}

module.exports = RevisionStore;
