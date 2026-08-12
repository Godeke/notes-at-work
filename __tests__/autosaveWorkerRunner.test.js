const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const NotesService = require('../src/notesService');
const { EventEmitter } = require('events');
const { AutosaveWorkerRunner, runAutosaveWorkerTask } = require('../src/autosaveWorkerRunner');

describe('autosave worker runner', () => {
  let base;
  let service;

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-autosave-worker-'));

    const notesDir = path.join(base, 'data', 'notes');
    const indexesDir = path.join(base, 'data', 'indexes');
    const attachmentsDir = path.join(base, 'data', 'attachments');

    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    await fs.mkdir(attachmentsDir, { recursive: true });

    await fs.writeFile(
      path.join(notesDir, 'worker-note.md'),
      [
        '---',
        'title: Worker Note',
        'created_at: 2026-01-01T00:00:00.000Z',
        'updated_at: 2026-01-01T00:00:00.000Z',
        '---',
        'Original body'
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

    await service.initialize();
  });

  afterEach(async () => {
    if (base) {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  test('returns updated note result and index state from worker thread', async () => {
    const nextBody = 'Updated from worker\n\n- [ ] queued task';

    const response = await runAutosaveWorkerTask({
      settings: {
        ...service.settings,
        collection_root: service.collectionRoot,
        enable_search_enrichment: false,
        enable_search_semantics: false
      },
      indexState: service.indexManager.serializeState(),
      relPath: 'data/notes/worker-note.md',
      bodyContent: nextBody
    });

    expect(response.workerDurationMs).toBeGreaterThan(0);
    expect(response.result).toEqual(expect.objectContaining({ ok: true }));
    expect(response.indexState).toBeTruthy();
    expect(response.indexState.searchDocuments['worker-note']).toEqual(
      expect.objectContaining({
        title: 'Worker Note',
        plainContent: nextBody,
        tasks: ['queued task']
      })
    );

    const saved = await service.fileManager.readNote(path.join(base, 'data', 'notes', 'worker-note.md'));
    expect(saved.content).toBe(nextBody);
  });

  test('reuses one worker for sequential autosave tasks', async () => {
    let workerCount = 0;
    class FakeWorker extends EventEmitter {
      constructor() {
        super();
        workerCount += 1;
      }

      postMessage(message) {
        queueMicrotask(() => this.emit('message', {
          id: message.id,
          result: { ok: true, currentPath: message.relPath },
          indexState: message.indexState
        }));
      }

      terminate() {
        return Promise.resolve(0);
      }
    }
    const runner = new AutosaveWorkerRunner({ workerFactory: () => new FakeWorker() });

    await runner.run({ relPath: 'data/notes/one.md', indexState: {} });
    await runner.run({ relPath: 'data/notes/two.md', indexState: {} });
    await runner.close();

    expect(workerCount).toBe(1);
  });
});
