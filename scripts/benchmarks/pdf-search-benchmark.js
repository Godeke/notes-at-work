const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { performance } = require('perf_hooks');
const PdfAttachmentIndex = require('../../src/pdfAttachmentIndex');
const { pdfFixture } = require('../../tests/helpers/pdfFixture');

async function run() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-pdf-benchmark-'));
  const attachmentsDirectory = path.join(root, 'data/attachments');
  const indexesDirectory = path.join(root, 'data/indexes');
  const count = Number(process.argv[2] || 60);
  const pagesPerPdf = 30;
  if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error('PDF count must be between 1 and 1000.');
  try {
    await fs.mkdir(path.join(attachmentsDirectory, 'benchmark'), { recursive: true });
    for (let index = 0; index < count; index++) {
      const pages = Array.from({ length: pagesPerPdf }, (_, page) => `Document ${index} page ${page} deployment validation reference unique${index} ` + 'Architecture customer recovery timeline evidence. '.repeat(12));
      await fs.writeFile(path.join(attachmentsDirectory, 'benchmark', `${index}.pdf`), pdfFixture(pages));
    }
    const options = { collectionRoot: root, attachmentsDirectory, indexesDirectory };
    const notes = [{ path: 'data/notes/benchmark.md' }];
    const index = new PdfAttachmentIndex(options);
    let last = performance.now();
    let maxTimerDelayMs = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      maxTimerDelayMs = Math.max(maxTimerDelayMs, now - last - 10);
      last = now;
    }, 10);
    let extractionMs;
    let restoreMs;
    try {
      const start = performance.now();
      await index.refresh(notes);
      extractionMs = performance.now() - start;
      const restored = new PdfAttachmentIndex(options);
      const restoreStart = performance.now();
      await restored.refresh(notes);
      restoreMs = performance.now() - restoreStart;
      await new Promise(resolve => setTimeout(resolve, 20));
    } finally { clearInterval(timer); }
    const times = [];
    for (let query = 0; query < 500; query++) {
      const start = performance.now();
      const matches = index.search(query % 2 ? 'deployment validation' : `unique${query % count}`);
      if (!matches.length) throw new Error('Benchmark search produced no matches.');
      times.push(performance.now() - start);
    }
    if (index.statuses().some(entry => entry.status !== 'ready')) throw new Error('Benchmark extraction failed.');
    times.sort((a, b) => a - b);
    console.log(JSON.stringify({ pdfCount: count, pages: count * pagesPerPdf, extractionMs: Math.round(extractionMs),
      restoreMs: Math.round(restoreMs), searchP95Ms: +times[Math.floor(times.length * 0.95)].toFixed(2),
      maxTimerDelayMs: +maxTimerDelayMs.toFixed(2) }, null, 2));
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
