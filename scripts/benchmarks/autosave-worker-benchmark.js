const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const NotesService = require('../../src/notesService');
const { AutosaveWorkerRunner, runAutosaveWorkerTask } = require('../../src/autosaveWorkerRunner');

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

async function createFixture(root, noteCount) {
  const settings = {
    collection_root: root,
    notes_directory: path.join(root, 'data', 'notes'),
    indexes_directory: path.join(root, 'data', 'indexes'),
    attachments_directory: path.join(root, 'data', 'attachments'),
    history_directory: path.join(root, 'data', 'history'),
    enable_search_enrichment: false,
    enable_search_semantics: false
  };
  const service = new NotesService(settings);
  await service.initialize({ deferHealthCheck: true });
  const created = await service.createNote('Autosave Benchmark', 'Initial');
  for (let index = 1; index < noteCount; index += 1) {
    await fs.writeFile(path.join(settings.notes_directory, `note-${index}.md`),
      `---\ntitle: Note ${index}\n---\nDeployment timeline ${index} [[autosave-benchmark]] ` + 'architecture customer recovery evidence '.repeat(20));
  }
  if (noteCount > 1) await service.rebuildIndexes();
  return { service, settings, relPath: created.path };
}

async function main() {
  const iterations = Math.max(3, Number(process.argv[2] || 10));
  const noteCount = Math.max(1, Number(process.argv[3] || 1));
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-autosave-benchmark-'));
  const originalLog = console.log;
  console.log = () => {};
  try {
    const { service, settings, relPath } = await createFixture(root, noteCount);
    let indexState = service.indexManager.serializeState();
    const oneShot = [];
    // Time the calling thread is held while it hands the save to a worker.
    const handoff = { oneShot: [], reusable: [] };
    const timed = (samples, start) => {
      const began = performance.now();
      const pending = start();
      samples.push(performance.now() - began);
      return pending;
    };
    for (let index = 0; index < iterations; index += 1) {
      const result = await timed(handoff.oneShot, () => runAutosaveWorkerTask({
        settings,
        indexState,
        relPath,
        bodyContent: `One-shot iteration ${index}`
      }));
      indexState = result.indexState;
      oneShot.push(result.workerDurationMs);
    }

    const runner = new AutosaveWorkerRunner();
    const warmup = await runner.run({
      settings,
      indexState,
      relPath,
      bodyContent: 'Reusable warmup'
    });
    indexState = warmup.indexState;
    const reusable = [];
    for (let index = 0; index < iterations; index += 1) {
      const result = await timed(handoff.reusable, () => runner.run({
        settings,
        indexState,
        relPath,
        bodyContent: `Reusable iteration ${index}`
      }));
      indexState = result.indexState;
      reusable.push(result.workerDurationMs);
    }
    await runner.close();
    console.log = originalLog;

    const report = {
      iterations,
      noteCount,
      oneShotMs: {
        p50: percentile(oneShot, 0.5).toFixed(2),
        p95: percentile(oneShot, 0.95).toFixed(2)
      },
      reusableMs: {
        p50: percentile(reusable, 0.5).toFixed(2),
        p95: percentile(reusable, 0.95).toFixed(2)
      },
      mainThreadHandoffP95Ms: {
        oneShot: percentile(handoff.oneShot, 0.95).toFixed(2),
        reusable: percentile(handoff.reusable, 0.95).toFixed(2)
      }
    };
    originalLog(JSON.stringify(report, null, 2));
  } finally {
    console.log = originalLog;
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
