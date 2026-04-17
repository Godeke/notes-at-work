const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const NotesService = require('../src/notesService');

describe('index health checks', () => {
  let base;
  let service;

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-index-health-'));
    const notesDir = path.join(base, 'data', 'notes');
    const indexesDir = path.join(base, 'data', 'indexes');
    const attachmentsDir = path.join(base, 'data', 'attachments');

    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    await fs.mkdir(attachmentsDir, { recursive: true });

    await fs.writeFile(
      path.join(notesDir, 'home.md'),
      [
        '---',
        'title: Home',
        'created_at: 2026-01-01T00:00:00.000Z',
        'updated_at: 2026-01-01T00:00:00.000Z',
        '---',
        '# Home',
        '',
        'No links here.'
      ].join('\n'),
      'utf8'
    );

    await fs.writeFile(
      path.join(notesDir, 'setup-notes.md'),
      [
        '---',
        'title: Setup Notes',
        'created_at: 2026-01-01T00:00:00.000Z',
        'updated_at: 2026-01-01T00:00:00.000Z',
        '---',
        '# Setup Notes',
        '',
        'Also no links here.'
      ].join('\n'),
      'utf8'
    );

    service = new NotesService({
      notes_directory: notesDir,
      indexes_directory: indexesDir,
      attachments_directory: attachmentsDir,
      collection_root: base,
      enable_search_enrichment: false,
      enable_search_semantics: false
    });

    await service.initialize({ deferHealthCheck: true });
  });

  afterEach(async () => {
    if (base) {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  test('targeted health repair removes stale backlinks without rebuilding', async () => {
    service.indexManager.forwardLinks.home = [];
    service.indexManager.backLinks['setup-notes'] = ['home'];

    const result = await service.ensureIndexHealth({ allowFullRebuild: false });

    expect(result.valid).toBe(true);
    expect(result.repaired).toBe(true);
    expect(result.rebuilt).toBe(false);
    expect(service.indexManager.forwardLinks.home).toEqual([]);
    expect(service.indexManager.backLinks['setup-notes']).toBeUndefined();
  });

  test('targeted health repair restores missing backlinks from source content', async () => {
    const fullPath = path.join(base, 'data', 'notes', 'home.md');
    await service.fileManager.updateNote(fullPath, '# Home\n\n[[setup-notes]]');
    const { metadata, content } = await service.fileManager.readNote(fullPath);
    const stat = await service.getFileStat(fullPath);
    service.indexManager.updateNoteTokensAndLinks(fullPath, metadata.title, content, stat, metadata);

    service.indexManager.backLinks['setup-notes'] = [];

    const result = await service.ensureIndexHealth({ allowFullRebuild: false });

    expect(result.valid).toBe(true);
    expect(result.rebuilt).toBe(false);
    expect(service.indexManager.forwardLinks.home).toEqual(['setup-notes']);
    expect(service.indexManager.backLinks['setup-notes']).toEqual(['home']);
  });
});
