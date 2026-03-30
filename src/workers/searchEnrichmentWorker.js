const { parentPort, workerData } = require('worker_threads');
const { buildSearchEnrichment } = require('../searchEnrichmentBuilder');

function run() {
  const job = workerData || {};
  const enrichment = buildSearchEnrichment(job);
  parentPort.postMessage({ enrichment });
}

try {
  run();
} catch (error) {
  parentPort.postMessage({
    error: error && error.message ? error.message : String(error),
    stack: error && error.stack ? error.stack : ''
  });
}
