const fs = require('fs').promises;

async function extractPdfPages(filePath, { ocr = false, onProgress = () => {} } = {}) {
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size > 50 * 1024 * 1024) throw new Error('PDF exceeds the 50 MiB extraction limit.');
  const bytes = await fs.readFile(filePath);
  if (bytes.length > 50 * 1024 * 1024) throw new Error('PDF exceeds the 50 MiB extraction limit.');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false,
    enableXfa: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  let document;
  let ocrWorker;
  try {
    document = await task.promise;
    if (document.numPages > 500) throw new Error('PDF exceeds the 500-page extraction limit.');
    const pages = [];
    let total = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      onProgress({ page: pageNumber, total: document.numPages });
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      let text = content.items.filter(item => typeof item.str === 'string')
        .map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('').trim();
      let recognition;
      if (ocr && !text) {
        const { createOcrWorker, recognizeImage } = require('./imageTextExtractor');
        const viewport = page.getViewport({ scale: 2 });
        if (viewport.width * viewport.height > 20_000_000 || viewport.width > 10000 || viewport.height > 10000) throw new Error('PDF page exceeds the OCR pixel limit.');
        if (!ocrWorker) ocrWorker = await createOcrWorker();
        const { createCanvas } = require('@napi-rs/canvas');
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        recognition = await recognizeImage(canvas.toBuffer('image/png'), ocrWorker);
        text = recognition.text;
      }
      total += text.length;
      if (total > 2_000_000) throw new Error('PDF text exceeds the extraction limit.');
      pages.push({ page: pageNumber, text, ...(recognition || {}) });
      page.cleanup();
    }
    return { pages, status: pages.some(page => page.text.trim()) ? 'ready' : (ocr ? 'no-text' : 'needs-ocr') };
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('Password-protected PDF cannot be indexed.');
    throw error;
  } finally {
    if (ocrWorker) await ocrWorker.terminate();
    await task.destroy();
  }
}

module.exports = { extractPdfPages };
