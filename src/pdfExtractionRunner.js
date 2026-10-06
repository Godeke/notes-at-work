const path = require('path');
const { Worker } = require('worker_threads');

function extractPdfInBackground(filePath, { timeoutMs = 60000, ocr = false, onProgress = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'workers', 'pdfTextWorker.js'), {
      workerData: { filePath, ocr }, resourceLimits: { maxOldGenerationSizeMb: 256 }
    });
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error('PDF extraction timed out. Retry or use a smaller document.')), timeoutMs);
    worker.on('message', message => {
      if (message.progress) { onProgress(message.progress); return; }
      finish(message.error ? new Error(message.error) : null, message.result);
    });
    worker.once('error', error => finish(error));
    worker.once('exit', code => { if (!settled) finish(new Error(`PDF extraction stopped (${code}).`)); });
  });
}

module.exports = { extractPdfInBackground };
