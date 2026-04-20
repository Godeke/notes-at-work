const { parentPort, workerData } = require('worker_threads');
const NotesService = require('../notesService');

async function run() {
  const { settings, relPath, bodyContent, indexState, saveOptions } = workerData || {};
  const service = new NotesService(settings || {});
  service.indexManager.hydrateState(indexState || {});

  const result = await service.updateNote(relPath, bodyContent, saveOptions || {});

  parentPort.postMessage({
    result,
    indexState: service.indexManager.serializeState()
  });
}

run().catch((error) => {
  parentPort.postMessage({
    error: error && error.message ? error.message : String(error),
    stack: error && error.stack ? error.stack : ''
  });
});
