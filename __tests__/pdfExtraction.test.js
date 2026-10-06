const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { extractPdfInBackground } = require('../src/pdfExtractionRunner');

function simplePdf(text) {
  const stream = `BT /F1 12 Tf 50 750 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  ];
  let document = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(document)); document += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(document);
  document += `xref\n0 ${offsets.length}\n0000000000 65535 f \n` + offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  return Buffer.from(document + `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf-extraction-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test('a worker extracts PDF text with its page reference', async () => {
  const file = path.join(root, 'searchable.pdf');
  await fs.writeFile(file, simplePdf('Searchable attachment phrase'));
  const result = await extractPdfInBackground(file);
  expect(result.status).toBe('ready');
  expect(result.pages).toEqual([{ page: 1, text: 'Searchable attachment phrase' }]);
});

test('blank PDFs are marked for OCR and malformed PDFs fail without changing the file', async () => {
  const blank = path.join(root, 'blank.pdf');
  await fs.writeFile(blank, simplePdf(''));
  expect((await extractPdfInBackground(blank)).status).toBe('needs-ocr');
  const invalid = path.join(root, 'invalid.pdf');
  await fs.writeFile(invalid, 'Not a PDF');
  await expect(extractPdfInBackground(invalid)).rejects.toThrow();
  expect(await fs.readFile(invalid, 'utf8')).toBe('Not a PDF');
});
