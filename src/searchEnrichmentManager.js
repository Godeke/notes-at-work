const path = require('path');
const { Worker } = require('worker_threads');
const SearchEnrichmentQueue = require('./searchEnrichmentQueue');

function runSearchEnrichmentWorker(job) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'workers', 'searchEnrichmentWorker.js'), {
      workerData: job
    });

    let settled = false;
    const finish = (handler) => (value) => {
      if (settled) return;
      settled = true;
      handler(value);
    };

    worker.once('message', finish((message) => {
      if (message && message.error) {
        reject(new Error(message.error));
        return;
      }
      resolve(message.enrichment || null);
    }));

    worker.once('error', finish(reject));
    worker.once('exit', finish((code) => {
      if (code === 0) return;
      reject(new Error(`Search enrichment worker exited with code ${code}`));
    }));
  });
}

class SearchEnrichmentManager {
  constructor({
    indexManager,
    saveIndexes,
    enabled = false,
    runner = runSearchEnrichmentWorker,
    logger = console
  }) {
    this.indexManager = indexManager;
    this.saveIndexes = saveIndexes;
    this.enabled = enabled;
    this.runner = runner;
    this.logger = logger;
    this.latestRequestedJobIdBySlug = new Map();
    this.queue = new SearchEnrichmentQueue(job => this.processJob(job));
    this.nextJobId = 1;
  }

  setEnabled(enabled) {
    this.enabled = !!enabled;
  }

  enqueue(job) {
    if (!this.enabled || !job || !job.slug) return null;

    const nextJob = {
      ...job,
      jobId: this.nextJobId++,
      enqueuedAt: new Date().toISOString()
    };
    this.latestRequestedJobIdBySlug.set(nextJob.slug, nextJob.jobId);
    this.queue.enqueue(nextJob);
    return nextJob.jobId;
  }

  async processJob(job) {
    if (!this.enabled) return { skipped: true, reason: 'disabled' };

    try {
      const enrichment = await this.runner(job);
      return await this.applyEnrichmentIfFresh(job, enrichment);
    } catch (error) {
      this.logger.warn(`SEARCH-ENRICHMENT: job failed for ${job.slug}: ${error.message}`);
      return { applied: false, reason: 'runner-error' };
    }
  }

  async applyEnrichmentIfFresh(job, enrichment) {
    if (!enrichment) return { applied: false, reason: 'empty-enrichment' };

    const latestJobId = this.latestRequestedJobIdBySlug.get(job.slug);
    if (latestJobId !== job.jobId) {
      return { applied: false, reason: 'superseded-job' };
    }

    const currentDocument = this.indexManager.searchDocuments[job.slug];
    if (!currentDocument) {
      return { applied: false, reason: 'missing-note' };
    }

    const currentHash = this.indexManager.createContentHash(currentDocument.title, currentDocument.plainContent);
    if (currentHash !== job.contentHash) {
      return { applied: false, reason: 'stale-content-hash' };
    }

    this.indexManager.applySearchEnrichment(job.slug, enrichment);
    await this.saveIndexes();
    return { applied: true };
  }

  flush() {
    return this.queue.flush();
  }
}

module.exports = {
  SearchEnrichmentManager,
  runSearchEnrichmentWorker
};
