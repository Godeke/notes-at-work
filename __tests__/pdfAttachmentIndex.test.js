const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const PdfAttachmentIndex = require('../src/pdfAttachmentIndex');

let root;
let options;
const notes = [{ path: 'data/notes/project.md' }];
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf-index-'));
  options = { collectionRoot: root, attachmentsDirectory: path.join(root, 'data/attachments'), indexesDirectory: path.join(root, 'data/indexes') };
  await fs.mkdir(path.join(options.attachmentsDirectory, 'project'), { recursive: true });
  await fs.writeFile(path.join(options.attachmentsDirectory, 'project', 'source.pdf'), 'PDF fixture');
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test('attachment page postings persist, are reused, and exclude deleted PDFs', async () => {
  const extract = jest.fn().mockResolvedValue({ status: 'ready', pages: [{ page: 2, text: 'Specific attachment phrase' }] });
  const first = new PdfAttachmentIndex({ ...options, extract });
  await first.refresh(notes);
  expect(first.search('attachment phrase')).toMatchObject([{ notePath: notes[0].path, name: 'source.pdf', page: 2 }]);
  const reopened = new PdfAttachmentIndex({ ...options, extract });
  await reopened.refresh(notes);
  expect(extract).toHaveBeenCalledTimes(1);
  expect(reopened.search('specific')[0].page).toBe(2);
  await fs.unlink(path.join(options.attachmentsDirectory, 'project', 'source.pdf'));
  await reopened.refresh(notes);
  expect(reopened.search('specific')).toEqual([]);
});

test('failed extraction has retry status and succeeds without changing the attachment', async () => {
  const extract = jest.fn().mockRejectedValueOnce(new Error('Malformed PDF')).mockResolvedValueOnce({ status: 'ready', pages: [{ page: 1, text: 'Recovered text' }] });
  const index = new PdfAttachmentIndex({ ...options, extract });
  await index.refresh(notes);
  expect(index.statuses()[0]).toMatchObject({ status: 'error', error: 'Malformed PDF' });
  expect(index.search('Recovered')).toEqual([]);
  await index.retry();
  expect(index.search('Recovered')).toHaveLength(1);
  expect(await fs.readFile(path.join(options.attachmentsDirectory, 'project', 'source.pdf'), 'utf8')).toBe('PDF fixture');
});

test('changing one PDF retains other postings without rebuilding the corpus', async () => {
  const other = path.join(options.attachmentsDirectory, 'project', 'other.pdf');
  await fs.writeFile(other, 'Other fixture');
  const extract = jest.fn(async file => ({ status: 'ready', pages: [{ page: 1, text: file === other ? 'Shared stable evidence' : 'Shared original evidence' }] }));
  const index = new PdfAttachmentIndex({ ...options, extract });
  await index.refresh(notes);
  const stable = index.pages.get('data/attachments/project/other.pdf\0' + '1');
  const rebuild = jest.spyOn(index, 'rebuildPostings');
  extract.mockImplementation(async () => ({ status: 'ready', pages: [{ page: 2, text: 'Shared replacement evidence' }] }));
  await fs.writeFile(path.join(options.attachmentsDirectory, 'project', 'source.pdf'), 'Changed PDF fixture content');
  await index.refresh(notes);
  expect(rebuild).not.toHaveBeenCalled();
  expect(index.pages.get('data/attachments/project/other.pdf\0' + '1')).toBe(stable);
  expect(index.search('original')).toEqual([]);
  expect(index.search('replacement')[0].page).toBe(2);
  expect(index.search('shared')).toHaveLength(2);
  index.invalidate('data/attachments/project/source.pdf');
  expect(index.search('shared')).toHaveLength(1);
  expect(index.postings.has('replacement')).toBe(false);
});

test('large posting restoration yields and invalidation during a yield cannot restore stale pages', async () => {
  const index = new PdfAttachmentIndex(options);
  const document = { path: 'data/attachments/project/source.pdf', status: 'ready', pages: Array.from({ length: 100 }, (_, page) => ({ page: page + 1, text: 'restoration evidence' })) };
  index.documents.set(document.path, document);
  let clock = 0;
  const now = jest.spyOn(Date, 'now').mockImplementation(() => { clock += 10; return clock; });
  try {
    const rebuilding = index.rebuildPostings();
    expect(index.pages.size).toBe(1);
    index.invalidate(document.path);
    await rebuilding;
    expect(index.search('restoration')).toEqual([]);
    expect(index.pages.size).toBe(0);
    expect(index.documentPages.size).toBe(0);
  } finally { now.mockRestore(); }
});

test('OCR retry retains recognition mode and restored cache reuses recognized pages', async () => {
  const extract = jest.fn().mockResolvedValueOnce({ status: 'needs-ocr', pages: [{ page: 1, text: '' }] })
    .mockRejectedValueOnce(new Error('OCR interrupted'))
    .mockResolvedValueOnce({ status: 'ready', pages: [{ page: 1, text: 'Recognized persistent evidence', source: 'ocr', confidence: 92 }] });
  const index = new PdfAttachmentIndex({ ...options, extract });
  await index.refresh(notes);
  await index.recognizeScans();
  expect(index.statuses()[0]).toMatchObject({ status: 'error', ocr: true });
  await index.retry();
  expect(extract.mock.calls[2][1]).toMatchObject({ ocr: true, timeoutMs: 300000 });
  const reopened = new PdfAttachmentIndex({ ...options, extract });
  await reopened.refresh(notes);
  expect(extract).toHaveBeenCalledTimes(3);
  expect(reopened.search('persistent')[0]).toMatchObject({ source: 'ocr', confidence: 92, page: 1 });
});

test('mixed PDF OCR preserves native text and does not reprocess blank pages repeatedly', async () => {
  const native = { page: 1, text: 'Original native layer' };
  const extract = jest.fn().mockResolvedValueOnce({ status: 'ready', pages: [native, { page: 2, text: '' }] })
    .mockResolvedValueOnce({ status: 'ready', pages: [native, { page: 2, text: 'Recognized scan', source: 'ocr' }, { page: 3, text: '', source: 'ocr' }] });
  const index = new PdfAttachmentIndex({ ...options, extract });
  await index.refresh(notes);
  await index.recognizeScans();
  expect(index.search('native')[0].source).toBeUndefined();
  expect(index.search('scan')[0]).toMatchObject({ page: 2, source: 'ocr' });
  await index.recognizeScans();
  expect(extract).toHaveBeenCalledTimes(2);
});

test('external invalidation retains requested OCR mode and removed owner removes matches', async () => {
  const extract = jest.fn().mockResolvedValueOnce({ status: 'needs-ocr', pages: [{ page: 1, text: '' }] })
    .mockResolvedValue({ status: 'ready', pages: [{ page: 1, text: 'Scanned replacement', source: 'ocr' }] });
  const index = new PdfAttachmentIndex({ ...options, extract });
  await index.refresh(notes);
  await index.recognizeScans();
  index.invalidate('data/attachments/project/source.pdf');
  await index.refresh(notes);
  expect(extract.mock.calls[2][1].ocr).toBe(true);
  expect(index.search('replacement')).toHaveLength(1);
  await index.refresh([]);
  expect(index.search('replacement')).toEqual([]);
  expect(index.statuses()).toEqual([]);
});

test('restoration yields across many small documents even when each document is cheap', async () => {
  const index = new PdfAttachmentIndex(options);
  for (let number = 0; number < 20; number++) index.documents.set(`file${number}`, { path: `file${number}`, status: 'ready', pages: [{ page: 1, text: 'Shared evidence' }] });
  let elapsed = 0;
  const now = jest.spyOn(Date, 'now').mockImplementation(() => elapsed);
  const add = index.addDocumentPostings.bind(index);
  index.addDocumentPostings = async document => { await add(document); elapsed += 5; };
  try {
    const restoring = index.rebuildPostings();
    await new Promise(resolve => setImmediate(resolve));
    expect(index.pages.size).toBeLessThan(20);
    await restoring;
    expect(index.search('evidence')).toHaveLength(20);
  } finally { now.mockRestore(); }
});
