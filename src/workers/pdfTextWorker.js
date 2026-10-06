const { parentPort, workerData } = require('worker_threads');
const { extractPdfPages } = require('../pdfTextExtractor');

const isPdf = require('path').extname(workerData.filePath).toLowerCase() === '.pdf';
const onProgress = progress => parentPort.postMessage({ progress });
const extraction = isPdf ? extractPdfPages(workerData.filePath, { ocr: workerData.ocr, onProgress }) : require('../imageTextExtractor').extractImageText(workerData.filePath, { onProgress });
extraction.then(result => parentPort.postMessage({ result }))
  .catch(error => parentPort.postMessage({ error: error.message }));
