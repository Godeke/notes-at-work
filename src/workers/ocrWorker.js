// Recognition uses bundled language/core files and supplied image bytes only.
const refuseNetwork = () => { throw new Error('OCR workers cannot access the network.'); };
global.fetch = refuseNetwork;
for (const protocol of ['http', 'https']) {
  const transport = require(protocol);
  transport.request = refuseNetwork;
  transport.get = refuseNetwork;
}
require('tesseract.js/src/worker-script/node/index.js');
