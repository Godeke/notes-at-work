const fs = require('fs').promises;
const { createWorker } = require('tesseract.js');
const language = require('@tesseract.js-data/eng');
const { loadImage } = require('@napi-rs/canvas');

async function createOcrWorker(onProgress = () => {}) {
  return createWorker('eng', 1, { langPath: language.langPath, gzip: language.gzip, cacheMethod: 'none',
    workerPath: require('path').join(__dirname, 'workers', 'ocrWorker.js'),
    logger: message => onProgress({ stage: message.status, percent: Math.round((message.progress || 0) * 100) }) });
}

async function recognizeImage(bytes, worker) {
  const image = await loadImage(bytes);
  if (image.width * image.height > 20_000_000 || image.width > 10000 || image.height > 10000) throw new Error('Image exceeds the OCR pixel limit.');
  const { data } = await worker.recognize(bytes);
  const text = data.text.trim();
  if (text.length > 2_000_000) throw new Error('OCR text exceeds the extraction limit.');
  return { text, source: 'ocr', confidence: data.confidence };
}

async function extractImageText(filePath, { onProgress = () => {} } = {}) {
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size > 20 * 1024 * 1024) throw new Error('Image exceeds the 20 MiB OCR limit.');
  const bytes = await fs.readFile(filePath);
  if (bytes.length > 20 * 1024 * 1024) throw new Error('Image exceeds the 20 MiB OCR limit.');
  const worker = await createOcrWorker(onProgress);
  try {
    const result = await recognizeImage(bytes, worker);
    return { status: result.text ? 'ready' : 'no-text', pages: [{ page: 1, ...result }] };
  } finally { await worker.terminate(); }
}

module.exports = { extractImageText, createOcrWorker, recognizeImage };
