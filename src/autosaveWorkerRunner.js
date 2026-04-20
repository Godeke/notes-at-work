const path = require('path');
const { Worker } = require('worker_threads');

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
  runAutosaveWorkerTask
};
