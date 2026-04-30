const fs = require('fs').promises;
const path = require('path');
const RevisionStore = require('../src/revisionStore');

describe('RevisionStore', () => {
  const testBase = path.join(process.cwd(), 'tmp-revision-store-test');
  const historyDir = path.join(testBase, 'history');
  const relPath = 'data/notes/history-test.md';

  async function expectMissing(targetPath) {
    await expect(fs.access(targetPath)).rejects.toMatchObject({ code: 'ENOENT' });
  }

  function buildRaw(title, content, extraMetadata = {}) {
    const lines = [
      '---',
      `title: ${title}`,
      ...Object.entries(extraMetadata).map(([key, value]) => `${key}: ${value}`),
      '---',
      content
    ];
    return lines.join('\n');
  }

  beforeEach(async () => {
    await fs.rm(testBase, { recursive: true, force: true });
    await fs.mkdir(historyDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(testBase, { recursive: true, force: true });
  });

  test('stores raw-only compressed revisions behind a manifest', async () => {
    const store = new RevisionStore({
      history_directory: historyDir,
      retention_policy: {
        compact_after_revision_count: 999
      }
    });
    const raw = buildRaw('History Test', 'Original content');

    await store.createRevision(relPath, {
      metadata: { title: 'History Test' },
      content: 'Original content',
      raw
    }, {
      revisionId: 'rev-1',
      createdAt: '2026-01-31T10:00:00.000Z',
      reason: 'update'
    });

    const noteHistoryDir = path.join(historyDir, 'data', 'notes', 'history-test');
    const manifestPath = path.join(noteHistoryDir, 'manifest.json');
    const payloadPath = path.join(noteHistoryDir, 'rev-1.raw.gz');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));

    await expect(fs.access(payloadPath)).resolves.toBeUndefined();
    expect(manifest.revisions).toHaveLength(1);
    expect(manifest.revisions[0]).toEqual(
      expect.objectContaining({
        revisionId: 'rev-1',
        title: 'History Test',
        compression: 'gzip'
      })
    );
    expect(manifest.revisions[0].raw).toBeUndefined();
    expect(manifest.revisions[0].content).toBeUndefined();
    expect(manifest.revisions[0].metadata).toBeUndefined();

    const listed = await store.listRevisions(relPath);
    expect(listed).toEqual([
      expect.objectContaining({
        revisionId: 'rev-1',
        title: 'History Test',
        byteSize: Buffer.byteLength(raw, 'utf8'),
        compression: 'gzip'
      })
    ]);

    const revision = await store.readRevision(relPath, 'rev-1');
    expect(revision.raw).toBe(raw);
    expect(revision.metadata.title).toBe('History Test');
    expect(revision.content).toContain('Original content');
    expect(revision.byteSize).toBe(Buffer.byteLength(raw, 'utf8'));
  });

  test('migrates legacy json revisions into compressed payloads and a manifest', async () => {
    const store = new RevisionStore({
      history_directory: historyDir
    });
    const noteHistoryDir = path.join(historyDir, 'data', 'notes', 'history-test');
    const legacyPath = path.join(noteHistoryDir, 'legacy-1.json');
    const raw = buildRaw('Legacy Title', 'Legacy content');
    const legacyRecord = {
      revisionId: 'legacy-1',
      relPath,
      createdAt: '2026-01-15T00:00:00.000Z',
      reason: 'update',
      title: 'Legacy Title',
      metadata: { title: 'Legacy Title' },
      content: 'Legacy content',
      raw,
      preview: 'Legacy content',
      byteSize: Buffer.byteLength(raw, 'utf8')
    };

    await fs.mkdir(noteHistoryDir, { recursive: true });
    await fs.writeFile(legacyPath, JSON.stringify(legacyRecord, null, 2), 'utf8');

    const listed = await store.listRevisions(relPath);
    expect(listed).toHaveLength(1);
    expect(listed[0].revisionId).toBe('legacy-1');

    const manifestPath = path.join(noteHistoryDir, 'manifest.json');
    const payloadPath = path.join(noteHistoryDir, 'legacy-1.raw.gz');
    await expect(fs.access(manifestPath)).resolves.toBeUndefined();
    await expect(fs.access(payloadPath)).resolves.toBeUndefined();
    await expectMissing(legacyPath);

    const revision = await store.readRevision(relPath, 'legacy-1');
    expect(revision.raw).toBe(raw);
    expect(revision.metadata.title).toBe('Legacy Title');
    expect(revision.content).toContain('Legacy content');
  });

  test('applies tiered retention while preserving restore backups', async () => {
    const fixedNow = new Date('2026-02-01T12:00:00.000Z');
    const store = new RevisionStore({
      history_directory: historyDir,
      now_provider: () => fixedNow,
      retention_policy: {
        compact_after_revision_count: 0
      }
    });

    const revisions = [
      { id: 'week-a', createdAt: '2025-12-23T09:00:00.000Z', reason: 'update' },
      { id: 'week-b', createdAt: '2025-12-24T18:00:00.000Z', reason: 'update' },
      { id: 'backup-a', createdAt: '2025-12-24T20:00:00.000Z', reason: 'restore-backup' },
      { id: 'day-a', createdAt: '2026-01-20T09:00:00.000Z', reason: 'update' },
      { id: 'day-b', createdAt: '2026-01-20T18:00:00.000Z', reason: 'update' },
      { id: 'hour-a', createdAt: '2026-01-30T10:05:00.000Z', reason: 'update' },
      { id: 'hour-b', createdAt: '2026-01-30T10:45:00.000Z', reason: 'update' },
      { id: 'hour-c', createdAt: '2026-01-30T11:15:00.000Z', reason: 'update' },
      { id: 'recent-a', createdAt: '2026-02-01T01:00:00.000Z', reason: 'update' },
      { id: 'recent-b', createdAt: '2026-02-01T05:00:00.000Z', reason: 'update' }
    ];

    for (const revision of revisions) {
      await store.createRevision(relPath, {
        metadata: { title: 'History Test' },
        content: `Snapshot ${revision.id}`,
        raw: buildRaw('History Test', `Snapshot ${revision.id}`)
      }, {
        revisionId: revision.id,
        createdAt: revision.createdAt,
        reason: revision.reason
      });
    }

    const listed = await store.listRevisions(relPath);
    const keptIds = listed.map(item => item.revisionId);
    expect(keptIds).toEqual([
      'recent-b',
      'recent-a',
      'hour-c',
      'hour-b',
      'day-b',
      'backup-a',
      'week-b'
    ]);

    const noteHistoryDir = path.join(historyDir, 'data', 'notes', 'history-test');
    await expectMissing(path.join(noteHistoryDir, 'hour-a.raw.gz'));
    await expectMissing(path.join(noteHistoryDir, 'day-a.raw.gz'));
    await expectMissing(path.join(noteHistoryDir, 'week-a.raw.gz'));
    await expect(fs.access(path.join(noteHistoryDir, 'backup-a.raw.gz'))).resolves.toBeUndefined();
  });
});
