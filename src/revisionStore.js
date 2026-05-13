const fs = require('fs').promises;
const path = require('path');
const { promisify } = require('util');
const zlib = require('zlib');
const yaml = require('js-yaml');

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

const DEFAULT_RETENTION_POLICY = {
  keep_all_ms: 24 * 60 * 60 * 1000,
  keep_hourly_ms: 7 * 24 * 60 * 60 * 1000,
  keep_daily_ms: 30 * 24 * 60 * 60 * 1000,
  compact_after_revision_count: 50
};

class RevisionStore {
  constructor(settings = {}) {
    this.settings = Object.assign({
      history_directory: path.join(process.cwd(), 'data', 'history'),
      compression: 'gzip',
      retention_policy: { ...DEFAULT_RETENTION_POLICY },
      now_provider: () => new Date()
    }, settings || {});

    this.settings.retention_policy = Object.assign(
      {},
      DEFAULT_RETENTION_POLICY,
      this.settings.retention_policy || {}
    );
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

  getLegacyRevisionFilePath(relPath, revisionId) {
    return path.join(this.getNoteHistoryDir(relPath), `${revisionId}.json`);
  }

  getManifestPath(relPath) {
    return path.join(this.getNoteHistoryDir(relPath), 'manifest.json');
  }

  getPayloadExtension(compression = this.settings.compression) {
    return compression === 'gzip' ? '.raw.gz' : '.raw';
  }

  getPayloadFilePath(relPath, revisionId, compression = this.settings.compression) {
    return path.join(
      this.getNoteHistoryDir(relPath),
      `${revisionId}${this.getPayloadExtension(compression)}`
    );
  }

  async findManifestPaths(dirPath = this.settings.history_directory) {
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      const manifests = [];

      for (const entry of entries) {
        const entryPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          manifests.push(...await this.findManifestPaths(entryPath));
        } else if (entry.isFile() && entry.name === 'manifest.json') {
          manifests.push(entryPath);
        }
      }

      return manifests;
    } catch (error) {
      if (error.code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  buildRevisionPreview(content) {
    const normalized = String(content || '').replace(/\s+/g, ' ').trim();
    if (!normalized) return '';
    return normalized.length > 160 ? `${normalized.slice(0, 160)}...` : normalized;
  }

  parseRawNote(raw) {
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
        } catch (error) {
          metadata = {};
        }
      }
    }

    return {
      metadata,
      content
    };
  }

  serializeRawNote(metadata = {}, content = '') {
    const frontmatter = yaml.dump(metadata, {
      lineWidth: -1,
      noRefs: true
    }).trimEnd();
    return `---\n${frontmatter}\n---\n${String(content || '')}`;
  }

  createRevisionRecord(relPath, snapshot = {}, options = {}) {
    const createdAt = options.createdAt || new Date().toISOString();
    const revisionId = options.revisionId || this.buildRevisionId(createdAt);
    const snapshotRaw = typeof snapshot.raw === 'string'
      ? snapshot.raw
      : this.serializeRawNote(snapshot.metadata || {}, snapshot.content || '');
    const parsed = this.parseRawNote(snapshotRaw);
    const metadata = snapshot.metadata || parsed.metadata || {};
    const content = typeof snapshot.content === 'string' ? snapshot.content : parsed.content || '';
    const raw = String(snapshotRaw || '');

    return {
      revisionId,
      relPath,
      createdAt,
      reason: options.reason || 'update',
      title: metadata.title || options.title || path.basename(relPath, '.md'),
      preview: options.preview || this.buildRevisionPreview(content),
      raw,
      rawByteSize: Buffer.byteLength(raw, 'utf8'),
      compression: this.settings.compression,
      schemaVersion: 2
    };
  }

  createManifestEntry(record, storedByteSize) {
    return {
      revisionId: record.revisionId,
      createdAt: record.createdAt,
      reason: record.reason || 'update',
      title: record.title || path.basename(record.relPath, '.md'),
      preview: record.preview || '',
      rawByteSize: Number(record.rawByteSize || 0),
      storedByteSize: Number(storedByteSize || 0),
      compression: record.compression || this.settings.compression,
      schemaVersion: record.schemaVersion || 2
    };
  }

  createEmptyManifest(relPath) {
    return {
      schemaVersion: 2,
      relPath,
      revisions: []
    };
  }

  sortRevisionsDescending(revisions = []) {
    return revisions.slice().sort((left, right) => {
      const leftTime = Date.parse(left.createdAt || 0);
      const rightTime = Date.parse(right.createdAt || 0);
      return rightTime - leftTime;
    });
  }

  async writeFileAtomic(filePath, content, encoding = null) {
    const dirPath = path.dirname(filePath);
    await this.ensureDir(dirPath);
    const tempFilePath = path.join(
      dirPath,
      `.tmp-${path.basename(filePath)}-${process.pid || 'pid'}-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );

    try {
      if (encoding) {
        await fs.writeFile(tempFilePath, content, encoding);
      } else {
        await fs.writeFile(tempFilePath, content);
      }
      await fs.rename(tempFilePath, filePath);
    } finally {
      try {
        await fs.unlink(tempFilePath);
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }
    }
  }

  async loadManifest(relPath) {
    const manifestPath = this.getManifestPath(relPath);
    try {
      const raw = await fs.readFile(manifestPath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        schemaVersion: parsed.schemaVersion || 2,
        relPath: parsed.relPath || relPath,
        revisions: Array.isArray(parsed.revisions) ? parsed.revisions : []
      };
    } catch (error) {
      if (error.code === 'ENOENT') {
        return this.createEmptyManifest(relPath);
      }
      throw error;
    }
  }

  async saveManifest(relPath, manifest) {
    const normalized = {
      schemaVersion: manifest.schemaVersion || 2,
      relPath: manifest.relPath || relPath,
      revisions: this.sortRevisionsDescending(manifest.revisions || [])
    };
    await this.writeFileAtomic(
      this.getManifestPath(relPath),
      JSON.stringify(normalized, null, 2),
      'utf8'
    );
    return normalized;
  }

  async readPayload(relPath, entry) {
    const payloadPath = this.getPayloadFilePath(relPath, entry.revisionId, entry.compression || this.settings.compression);
    const payload = await fs.readFile(payloadPath);
    if ((entry.compression || this.settings.compression) === 'gzip') {
      const inflated = await gunzip(payload);
      return inflated.toString('utf8');
    }
    return payload.toString('utf8');
  }

  async writePayload(relPath, record) {
    const payloadPath = this.getPayloadFilePath(relPath, record.revisionId, record.compression);
    const rawBuffer = Buffer.from(String(record.raw || ''), 'utf8');
    const payload = record.compression === 'gzip'
      ? await gzip(rawBuffer)
      : rawBuffer;

    await this.writeFileAtomic(payloadPath, payload);
    return {
      payloadPath,
      storedByteSize: payload.byteLength
    };
  }

  async getLegacyRevisionFiles(relPath) {
    const historyDir = this.getNoteHistoryDir(relPath);
    try {
      const entries = await fs.readdir(historyDir, { withFileTypes: true });
      return entries
        .filter(entry => entry.isFile() && entry.name.endsWith('.json') && entry.name !== 'manifest.json')
        .map(entry => path.join(historyDir, entry.name));
    } catch (error) {
      if (error.code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  normalizeLegacyRecord(relPath, legacyRecord = {}) {
    const raw = typeof legacyRecord.raw === 'string'
      ? legacyRecord.raw
      : this.serializeRawNote(legacyRecord.metadata || {}, legacyRecord.content || '');
    const parsed = this.parseRawNote(raw);
    const content = typeof legacyRecord.content === 'string' ? legacyRecord.content : parsed.content || '';

    return {
      revisionId: legacyRecord.revisionId || this.buildRevisionId(legacyRecord.createdAt),
      relPath,
      createdAt: legacyRecord.createdAt || new Date().toISOString(),
      reason: legacyRecord.reason || 'update',
      title: legacyRecord.title || parsed.metadata.title || path.basename(relPath, '.md'),
      preview: legacyRecord.preview || this.buildRevisionPreview(content),
      raw,
      rawByteSize: Number(
        legacyRecord.rawByteSize ||
        legacyRecord.byteSize ||
        Buffer.byteLength(raw, 'utf8')
      ),
      compression: this.settings.compression,
      schemaVersion: 2
    };
  }

  async migrateLegacyRevisions(relPath) {
    const legacyFiles = await this.getLegacyRevisionFiles(relPath);
    if (legacyFiles.length === 0) {
      return this.loadManifest(relPath);
    }

    const manifest = await this.loadManifest(relPath);
    const existingRevisionIds = new Set(
      (manifest.revisions || []).map(entry => entry.revisionId)
    );
    const migratedFiles = [];

    for (const legacyFilePath of legacyFiles) {
      const legacyRaw = await fs.readFile(legacyFilePath, 'utf8');
      const legacyRecord = JSON.parse(legacyRaw);
      const normalized = this.normalizeLegacyRecord(relPath, legacyRecord);

      if (existingRevisionIds.has(normalized.revisionId)) {
        migratedFiles.push(legacyFilePath);
        continue;
      }

      const { storedByteSize } = await this.writePayload(relPath, normalized);
      manifest.revisions.push(this.createManifestEntry(normalized, storedByteSize));
      existingRevisionIds.add(normalized.revisionId);
      migratedFiles.push(legacyFilePath);
    }

    const savedManifest = await this.saveManifest(relPath, manifest);

    for (const legacyFilePath of migratedFiles) {
      try {
        await fs.unlink(legacyFilePath);
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }
    }

    return savedManifest;
  }

  summarizeManifestEntry(relPath, entry = {}) {
    return {
      revisionId: entry.revisionId,
      createdAt: entry.createdAt,
      reason: entry.reason || 'update',
      title: entry.title || path.basename(relPath, '.md'),
      preview: entry.preview || '',
      byteSize: Number(entry.rawByteSize || 0),
      storedByteSize: Number(entry.storedByteSize || 0),
      compression: entry.compression || this.settings.compression
    };
  }

  getWeekBucketKey(date) {
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const dayNumber = target.getUTCDay() || 7;
    target.setUTCDate(target.getUTCDate() + 4 - dayNumber);
    const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
    const weekNumber = Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
    return `${target.getUTCFullYear()}-W${String(weekNumber).padStart(2, '0')}`;
  }

  selectRetainedRevisionIds(revisions, now) {
    const keepIds = new Set();
    const hourlyBuckets = new Set();
    const dailyBuckets = new Set();
    const weeklyBuckets = new Set();
    const sorted = this.sortRevisionsDescending(revisions);
    const policy = this.settings.retention_policy;

    if (sorted.length > 0) {
      keepIds.add(sorted[0].revisionId);
    }

    for (const revision of sorted) {
      const revisionTime = Date.parse(revision.createdAt || 0);
      if (!Number.isFinite(revisionTime)) {
        keepIds.add(revision.revisionId);
        continue;
      }

      if (revision.reason === 'restore-backup' || revision.pinned) {
        keepIds.add(revision.revisionId);
        continue;
      }

      const ageMs = now.getTime() - revisionTime;
      if (ageMs <= policy.keep_all_ms) {
        keepIds.add(revision.revisionId);
        continue;
      }

      const revisionDate = new Date(revisionTime);
      if (ageMs <= policy.keep_hourly_ms) {
        const bucket = revisionDate.toISOString().slice(0, 13);
        if (!hourlyBuckets.has(bucket)) {
          hourlyBuckets.add(bucket);
          keepIds.add(revision.revisionId);
        }
        continue;
      }

      if (ageMs <= policy.keep_daily_ms) {
        const bucket = revisionDate.toISOString().slice(0, 10);
        if (!dailyBuckets.has(bucket)) {
          dailyBuckets.add(bucket);
          keepIds.add(revision.revisionId);
        }
        continue;
      }

      const bucket = this.getWeekBucketKey(revisionDate);
      if (!weeklyBuckets.has(bucket)) {
        weeklyBuckets.add(bucket);
        keepIds.add(revision.revisionId);
      }
    }

    return keepIds;
  }

  async compactManifest(relPath, manifest) {
    const revisions = this.sortRevisionsDescending(manifest.revisions || []);
    const policy = this.settings.retention_policy;

    if (revisions.length <= policy.compact_after_revision_count) {
      return manifest;
    }

    const keepIds = this.selectRetainedRevisionIds(revisions, this.settings.now_provider());
    const keptRevisions = [];
    const removedRevisions = [];

    for (const revision of revisions) {
      if (keepIds.has(revision.revisionId)) {
        keptRevisions.push(revision);
      } else {
        removedRevisions.push(revision);
      }
    }

    for (const revision of removedRevisions) {
      const payloadPath = this.getPayloadFilePath(
        relPath,
        revision.revisionId,
        revision.compression || this.settings.compression
      );
      try {
        await fs.unlink(payloadPath);
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }
    }

    const nextManifest = {
      ...manifest,
      revisions: keptRevisions
    };

    return this.saveManifest(relPath, nextManifest);
  }

  async createRevision(relPath, snapshot = {}, options = {}) {
    await this.migrateLegacyRevisions(relPath);

    const record = this.createRevisionRecord(relPath, snapshot, options);
    const { storedByteSize } = await this.writePayload(relPath, record);
    const manifest = await this.loadManifest(relPath);
    manifest.revisions.push(this.createManifestEntry(record, storedByteSize));
    const savedManifest = await this.saveManifest(relPath, manifest);
    await this.compactManifest(relPath, savedManifest);

    const parsed = this.parseRawNote(record.raw);
    return {
      revisionId: record.revisionId,
      relPath,
      createdAt: record.createdAt,
      reason: record.reason,
      title: record.title,
      metadata: parsed.metadata || {},
      content: parsed.content || '',
      raw: record.raw,
      preview: record.preview,
      byteSize: record.rawByteSize,
      storedByteSize,
      compression: record.compression,
      schemaVersion: record.schemaVersion
    };
  }

  async listRevisions(relPath) {
    const manifest = await this.migrateLegacyRevisions(relPath);
    return this.sortRevisionsDescending(manifest.revisions || [])
      .map(entry => this.summarizeManifestEntry(relPath, entry));
  }

  async listLatestRevisionByNote() {
    const manifests = await this.findManifestPaths();
    const notes = [];

    for (const manifestPath of manifests) {
      let parsed;
      try {
        parsed = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
      } catch (error) {
        continue;
      }

      const relPath = parsed.relPath;
      if (!relPath || !Array.isArray(parsed.revisions) || parsed.revisions.length === 0) {
        continue;
      }

      const latest = this.sortRevisionsDescending(parsed.revisions)[0];
      notes.push({
        relPath,
        historyDir: path.dirname(manifestPath),
        latest: this.summarizeManifestEntry(relPath, latest)
      });
    }

    return notes.sort((left, right) => {
      const leftTime = Date.parse(left.latest && left.latest.createdAt || 0);
      const rightTime = Date.parse(right.latest && right.latest.createdAt || 0);
      return rightTime - leftTime;
    });
  }

  async deleteHistoryForNote(relPath) {
    const historyDir = this.getNoteHistoryDir(relPath);
    await fs.rm(historyDir, { recursive: true, force: true });
    return historyDir;
  }

  async readRevision(relPath, revisionId) {
    const manifest = await this.migrateLegacyRevisions(relPath);
    const entry = (manifest.revisions || []).find(item => item.revisionId === revisionId);

    if (entry) {
      const raw = await this.readPayload(relPath, entry);
      const parsed = this.parseRawNote(raw);
      return {
        revisionId: entry.revisionId,
        relPath,
        createdAt: entry.createdAt,
        reason: entry.reason || 'update',
        title: entry.title || path.basename(relPath, '.md'),
        metadata: parsed.metadata || {},
        content: parsed.content || '',
        raw,
        preview: entry.preview || this.buildRevisionPreview(parsed.content),
        byteSize: Number(entry.rawByteSize || Buffer.byteLength(raw, 'utf8')),
        storedByteSize: Number(entry.storedByteSize || 0),
        compression: entry.compression || this.settings.compression,
        schemaVersion: entry.schemaVersion || 2
      };
    }

    const legacyPath = this.getLegacyRevisionFilePath(relPath, revisionId);
    const raw = await fs.readFile(legacyPath, 'utf8');
    return JSON.parse(raw);
  }
}

module.exports = RevisionStore;
