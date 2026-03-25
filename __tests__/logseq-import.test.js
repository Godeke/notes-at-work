const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const NotesService = require('../src/notesService');
const ConfigManager = require('../src/configManager');

describe('Logseq note import', () => {
  let baseDir;
  let collectionRoot;
  let sourceRoot;
  let service;

  beforeEach(async () => {
    baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-logseq-import-'));
    collectionRoot = path.join(baseDir, 'collection');
    sourceRoot = path.join(baseDir, 'logseq');

    await fs.mkdir(path.join(collectionRoot, 'data', 'notes'), { recursive: true });
    await fs.mkdir(path.join(collectionRoot, 'data', 'indexes'), { recursive: true });
    await fs.mkdir(path.join(collectionRoot, 'data', 'attachments'), { recursive: true });

    await fs.mkdir(path.join(sourceRoot, 'pages'), { recursive: true });
    await fs.mkdir(path.join(sourceRoot, 'assets'), { recursive: true });
    await fs.mkdir(path.join(sourceRoot, 'journals'), { recursive: true });
    await fs.mkdir(path.join(sourceRoot, 'whiteboards'), { recursive: true });

    service = new NotesService({
      notes_directory: path.join(collectionRoot, 'data', 'notes'),
      indexes_directory: path.join(collectionRoot, 'data', 'indexes'),
      attachments_directory: path.join(collectionRoot, 'data', 'attachments'),
      collection_root: collectionRoot
    });
  });

  afterEach(async () => {
    try {
      await fs.rm(baseDir, { recursive: true, force: true });
    } catch (error) {
      // ignore cleanup failures in test teardown
    }
  });

  test('imports page notes, rewrites wiki links, copies assets, and rebuilds indexes', async () => {
    await fs.writeFile(
      path.join(sourceRoot, 'pages', 'Home.md'),
      [
        '- [[AI Hub]]',
        '- ![diagram](../assets/home-image.png){:height 100, :width 200}',
        '- id:: 1234',
        '- searchable phrase'
      ].join('\n'),
      'utf8'
    );

    await fs.writeFile(
      path.join(sourceRoot, 'pages', 'AI Hub.md'),
      '- second note content',
      'utf8'
    );

    await fs.writeFile(
      path.join(sourceRoot, 'journals', '2026_03_24.md'),
      '- ignored journal',
      'utf8'
    );

    await fs.writeFile(
      path.join(sourceRoot, 'whiteboards', 'Board.edn'),
      '{}',
      'utf8'
    );

    await fs.writeFile(
      path.join(sourceRoot, 'assets', 'home-image.png'),
      Buffer.from('png-data'),
    );

    const report = await service.importLogseqNotes(sourceRoot);

    expect(report.notesImported).toBe(2);
    expect(report.assetsCopied).toBe(1);
    expect(report.notesSkipped).toEqual([]);

    const homePath = path.join(collectionRoot, 'data', 'notes', 'home.md');
    const aiHubPath = path.join(collectionRoot, 'data', 'notes', 'ai-hub.md');
    const importedHome = await fs.readFile(homePath, 'utf8');

    expect(await fs.readFile(aiHubPath, 'utf8')).toContain('second note content');
    expect(importedHome).toContain('[[ai-hub]]');
    expect(importedHome).toContain('data/attachments/home/home-image.png');
    expect(importedHome).not.toContain('{:height 100, :width 200}');
    expect(importedHome).toContain('id:: 1234');

    const copiedAsset = path.join(collectionRoot, 'data', 'attachments', 'home', 'home-image.png');
    await expect(fs.access(copiedAsset)).resolves.toBeUndefined();

    const reportPath = path.join(collectionRoot, 'imports', 'logseq-import-report.json');
    const savedReport = JSON.parse(await fs.readFile(reportPath, 'utf8'));
    expect(savedReport.notesImported).toBe(2);

    const stats = service.getLinkStats();
    expect(stats['ai-hub'].inboundFrom).toContain('home');

    const searchResults = await service.search('searchable phrase');
    expect(searchResults.results.some(result => result.path === 'data/notes/home.md')).toBe(true);
  });

  test('validates logseq import sources by pages directory', async () => {
    const configManager = new ConfigManager(path.join(baseDir, 'config.json'));

    const valid = await configManager.validateLogseqImportSource(sourceRoot);
    expect(valid.valid).toBe(true);
    expect(valid.noteRoot.endsWith(path.join('logseq', 'pages'))).toBe(true);

    const invalidRoot = path.join(baseDir, 'not-logseq');
    await fs.mkdir(invalidRoot, { recursive: true });
    const invalid = await configManager.validateLogseqImportSource(invalidRoot);
    expect(invalid.valid).toBe(false);
  });
});
