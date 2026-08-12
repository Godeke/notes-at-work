const path = require('path');
const { Worker } = require('worker_threads');

class AutosaveWorkerRunner {
  constructor({
    workerPath = path.join(__dirname, 'workers', 'autosaveWorker.js'),
    workerFactory = null
  } = {}) {
    this.workerPath = workerPath;
    this.workerFactory = workerFactory || (() => new Worker(this.workerPath));
    this.worker = null;
    this.nextId = 0;
    this.pending = new Map();
  }

  ensureWorker() {
    if (this.worker) return this.worker;
    const worker = this.workerFactory();
    worker.on('message', (message) => {
      const pending = this.pending.get(message && message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) {
        const error = new Error(message.error);
        if (message.stack) error.stack = message.stack;
        pending.reject(error);
        return;
      }
      pending.resolve({
        result: message.result || null,
        indexState: message.indexState || null,
        workerDurationMs: Number(process.hrtime.bigint() - pending.startedAt) / 1e6
      });
    });
    const rejectPending = (error) => {
      if (this.worker !== worker) return;
      this.worker = null;
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
    };
    worker.on('error', rejectPending);
    worker.on('exit', (code) => {
      if (code !== 0) rejectPending(new Error(`Autosave worker exited with code ${code}`));
      else if (this.worker === worker) this.worker = null;
    });
    this.worker = worker;
    return worker;
  }

  run(task) {
    const worker = this.ensureWorker();
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, startedAt: process.hrtime.bigint() });
      worker.postMessage({ ...task, id });
    });
  }

  async close() {
    const worker = this.worker;
    this.worker = null;
    if (!worker) return;
    for (const pending of this.pending.values()) {
      pending.reject(new Error('Autosave worker closed'));
    }
    this.pending.clear();
    await worker.terminate();
  }
}

function runAutosaveWorkerTask({
  settings,
  indexState,
  relPath,
  bodyContent,
  saveOptions = {},
  workerPath = path.join(__dirname, 'workers', 'autosaveWorker.js')
}) {
  return new Promise((resolve, reject) => {
    const startedAt = process.hrtime.bigint();
    const worker = new Worker(workerPath, {
      workerData: {
        settings,
        indexState,
        relPath,
        bodyContent,
        saveOptions
      }
    });

    let settled = false;
    const finish = (handler) => (value) => {
      if (settled) return;
      settled = true;
      handler(value);
    };

    worker.once('message', finish((message) => {
      if (message && message.error) {
        const error = new Error(message.error);
        if (message.stack) error.stack = message.stack;
        reject(error);
        return;
      }

      resolve({
        result: message && message.result ? message.result : null,
        indexState: message && message.indexState ? message.indexState : null,
        workerDurationMs: Number(process.hrtime.bigint() - startedAt) / 1e6
      });
    }));

    worker.once('error', finish(reject));
    worker.once('exit', finish((code) => {
      if (code === 0) return;
      reject(new Error(`Autosave worker exited with code ${code}`));
    }));
  });
}

module.exports = {
  AutosaveWorkerRunner,
  runAutosaveWorkerTask
};
