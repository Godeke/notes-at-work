const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');
const { extractImageText } = require('../src/imageTextExtractor');
const { extractPdfInBackground } = require('../src/pdfExtractionRunner');
const { scannedPdfFixture } = require('../tests/helpers/scannedPdfFixture');

test('offline OCR extracts generated image text and preserves source bytes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-image-ocr-'));
  const file = path.join(root, 'text.png');
  const canvas = createCanvas(1200, 220);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 1200, 220);
  context.fillStyle = 'black';
  context.font = '48px Arial';
  context.fillText('Searchable image evidence', 40, 110);
  const bytes = canvas.toBuffer('image/png');
  await fs.writeFile(file, bytes);
  const originalFetch = global.fetch;
  global.fetch = () => { throw new Error('OCR must not access the network'); };
  try {
    const progress = [];
    const result = await extractImageText(file, { onProgress: entry => progress.push(entry) });
    expect(progress.some(entry => entry.stage === 'recognizing text' && entry.percent === 100)).toBe(true);
    expect(result.status).toBe('ready');
    expect(result.pages[0]).toMatchObject({ page: 1, source: 'ocr' });
    expect(result.pages[0].text.toLowerCase()).toContain('searchable image evidence');
    expect(await fs.readFile(file)).toEqual(bytes);
  } finally {
    global.fetch = originalFetch;
    await fs.rm(root, { recursive: true, force: true });
  }
}, 30000);

test('scanned PDF OCR recognizes image-only text with page provenance without modifying the PDF', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-scan-ocr-'));
  const file = path.join(root, 'scan.pdf');
  const canvas = createCanvas(1200, 220);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 1200, 220);
  context.fillStyle = 'black';
  context.font = '48px Arial';
  context.fillText('Scanned document evidence', 40, 110);
  const bytes = scannedPdfFixture(canvas.toBuffer('image/jpeg'), 1200, 220);
  await fs.writeFile(file, bytes);
  try {
    expect((await extractPdfInBackground(file)).status).toBe('needs-ocr');
    const progress = [];
    const result = await extractPdfInBackground(file, { ocr: true, onProgress: entry => progress.push(entry) });
    expect(progress).toEqual([{ page: 1, total: 1 }]);
    expect(result.status).toBe('ready');
    expect(result.pages[0]).toMatchObject({ page: 1, source: 'ocr' });
    expect(result.pages[0].text.toLowerCase()).toContain('scanned document evidence');
    expect(await fs.readFile(file)).toEqual(bytes);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}, 30000);
