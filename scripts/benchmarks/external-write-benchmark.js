const fs = require('fs').promises;
const path = require('path');
const { performance } = require('perf_hooks');
const NotesService = require('../../src/notesService');

async function createService(baseDir, enableContentHashing) {
  const notesDir = path.join(baseDir, 'notes');
  const indexesDir = path.join(baseDir, 'indexes');
  const attachmentsDir = path.join(baseDir, 'attachments');

  await fs.mkdir(notesDir, { recursive: true });
  await fs.mkdir(indexesDir, { recursive: true });
  await fs.mkdir(attachmentsDir, { recursive: true });

  const service = new NotesService({
    notes_directory: notesDir,
    indexes_directory: indexesDir,
    attachments_directory: attachmentsDir,
    enable_content_hashing: enableContentHashing
  });

  await service.initialize();
  return service;
}

async function timeScenario(label, iterations, runner) {
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    await runner(i);
  }
  const durationMs = performance.now() - start;
  console.log(`${label}: ${durationMs.toFixed(2)}ms total, ${(durationMs / iterations).toFixed(2)}ms/op`);
}

async function main() {
  const tmpRoot = path.join(process.cwd(), 'tmp-bench-external-writes');
  await fs.rm(tmpRoot, { recursive: true, force: true });

  try {
    const plainBase = path.join(tmpRoot, 'plain');
    const plainService = await createService(plainBase, false);
    const plainNote = await plainService.createNote('Benchmark Note', 'Stable benchmark content.');
    const plainFullPath = path.join(plainService.collectionRoot, plainNote.path);

    await timeScenario('unchanged watcher events (metadata gate)', 100, async () => {
      await plainService.handleExternalFileChange(plainFullPath, 'change');
    });

    const hashBase = path.join(tmpRoot, 'hash');
    const hashService = await createService(hashBase, true);
    const hashNote = await hashService.createNote('Hash Benchmark', 'Stable benchmark content.');
    const hashFullPath = path.join(hashService.collectionRoot, hashNote.path);

    await timeScenario('harmless rewrites (hash gate)', 50, async (index) => {
      const raw = await fs.readFile(hashFullPath, 'utf8');
      const replacement = `updated_at: 2026-12-31T23:59:${String(index % 60).padStart(2, '0')}.999Z`;
      const rewritten = raw.replace(
        /updated_at:\s+\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/,
        replacement
      );
      await fs.writeFile(hashFullPath, rewritten, 'utf8');
      await hashService.handleExternalFileChange(hashFullPath, 'change');
    });
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error('Benchmark failed:', error);
  process.exitCode = 1;
});
