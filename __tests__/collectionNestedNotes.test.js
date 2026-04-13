const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const ConfigManager = require('../src/configManager');
const NotesService = require('../src/notesService');

describe('nested collection notes', () => {
  let rootDir;
  let collectionDir;
  let configPath;

  async function writeNote(filePath, title, body) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(
      filePath,
      `---\ntitle: ${title}\n---\n${body}\n`,
      'utf8'
    );
  }

  beforeEach(async () => {
    rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-nested-test-'));
    collectionDir = path.join(rootDir, 'collection');
    configPath = path.join(rootDir, 'config.json');
    await fs.mkdir(path.join(collectionDir, 'data', 'indexes'), { recursive: true });
    await fs.mkdir(path.join(collectionDir, 'data', 'attachments'), { recursive: true });
  });

  afterEach(async () => {
    if (rootDir) {
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });

  test('validateCollection counts markdown notes recursively under data/notes', async () => {
    await writeNote(path.join(collectionDir, 'data', 'notes', 'home.md'), 'Home', 'root note');
    await writeNote(path.join(collectionDir, 'data', 'notes', 'projects', 'child.md'), 'Child', 'nested note');

    const configManager = new ConfigManager(configPath);
    const validation = await configManager.validateCollection(collectionDir);

    expect(validation.valid).toBe(true);
    expect(validation.hasNotes).toBe(true);
    expect(validation.noteCount).toBe(2);
    expect(validation.message).toBe('Valid collection with 2 notes');
  });

  test('NotesService indexes nested markdown notes on initialize', async () => {
    await writeNote(path.join(collectionDir, 'data', 'notes', 'home.md'), 'Home', 'root note');
    await writeNote(path.join(collectionDir, 'data', 'notes', 'projects', 'child.md'), 'Child', 'nested note');

    const configManager = new ConfigManager(configPath);
    const service = new NotesService(configManager.getCollectionPaths(collectionDir));

    await service.initialize();

    const result = await service.listNotes();
    const notePaths = result.notes.map(note => note.path);

    expect(notePaths).toContain('data/notes/home.md');
    expect(notePaths).toContain('data/notes/projects/child.md');
  });
});
