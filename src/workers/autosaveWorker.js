const { parentPort, workerData } = require('worker_threads');
const NotesService = require('../notesService');

async function run(task = workerData || {}) {
  const { settings, relPath, bodyContent, indexState, saveOptions } = task;
  const service = new NotesService(settings || {});
  service.indexManager.hydrateState(indexState || {});

  const result = await service.updateNote(relPath, bodyContent, saveOptions || {});

  return {
    id: task.id,
    result,
    indexState: service.indexManager.serializeState()
  };
}

async function respond(task) {
  try {
    parentPort.postMessage(await run(task));
  } catch (error) {
    parentPort.postMessage({
      id: task && task.id,
      error: error && error.message ? error.message : String(error),
      stack: error && error.stack ? error.stack : ''
    });
  }
}

if (workerData && workerData.relPath) {
  respond(workerData);
} else {
  parentPort.on('message', (task) => {
    respond(task);
  });
}
