class SearchEnrichmentQueue {
  constructor(handler) {
    if (typeof handler !== 'function') {
      throw new Error('SearchEnrichmentQueue requires a handler function');
    }

    this.handler = handler;
    this.pendingJobs = new Map();
    this.processing = false;
    this.idleResolvers = [];
  }

  enqueue(job) {
    if (!job || !job.slug) {
      throw new Error('SearchEnrichmentQueue requires jobs with a slug');
    }

    this.pendingJobs.set(job.slug, job);
    this.processLoop();
  }

  async processLoop() {
    if (this.processing) return;

    this.processing = true;
    while (this.pendingJobs.size > 0) {
      const [slug, job] = this.pendingJobs.entries().next().value;
      this.pendingJobs.delete(slug);
      try {
        await this.handler(job);
      } catch (error) {
        // Swallow queue-level errors so later jobs can continue.
      }
    }
    this.processing = false;
    this.resolveIdle();
  }

  async flush() {
    if (!this.processing && this.pendingJobs.size === 0) {
      return;
    }

    await new Promise((resolve) => {
      this.idleResolvers.push(resolve);
    });
  }

  resolveIdle() {
    const resolvers = this.idleResolvers.splice(0, this.idleResolvers.length);
    resolvers.forEach(resolve => resolve());
  }
}

module.exports = SearchEnrichmentQueue;
