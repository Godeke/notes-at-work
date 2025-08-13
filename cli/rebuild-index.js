#!/usr/bin/env node
const path = require('path');
const IndexManager = require('../src/indexManager');

(async () => {
  const im = new IndexManager();
  console.log('Rebuilding indexes...');
  await im.rebuildIndexes((processed, total) => {
    process.stdout.write(`Processed ${processed}/${total}\r`);
  });
  console.log('\nDone. Indexes written to', im.settings.indexes_directory);
})();
