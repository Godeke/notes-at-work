const path = require('path');
const fs = require('fs').promises;
const NotesService = require('../src/notesService');
const { createMcpHttpServer } = require('../src/mcpHttpServer');

describe('mcpHttpServer', () => {
  const testBase = path.join(process.cwd(), 'tmp-mcp-http-test');
  const notesDir = path.join(testBase, 'data', 'notes');
  const indexesDir = path.join(testBase, 'data', 'indexes');
  const attachmentsDir = path.join(testBase, 'data', 'attachments');
  const historyDir = path.join(testBase, 'data', 'history');

  let service;
  let server;

  beforeEach(async () => {
    await fs.rm(testBase, { recursive: true, force: true });
    await fs.mkdir(notesDir, { recursive: true });
    await fs.mkdir(indexesDir, { recursive: true });
    await fs.mkdir(attachmentsDir, { recursive: true });
    await fs.mkdir(historyDir, { recursive: true });

    service = new NotesService({
      notes_directory: notesDir,
      indexes_directory: indexesDir,
      attachments_directory: attachmentsDir,
      history_directory: historyDir,
      collection_root: testBase,
      enable_search_enrichment: false,
      enable_search_semantics: false
    });
    await service.initialize();
    server = createMcpHttpServer({
      port: 0,
      serviceProvider: () => service
    });
  });

  afterEach(async () => {
    if (server) {
      await server.stop();
    }
    await fs.rm(testBase, { recursive: true, force: true });
  });

  test('serves MCP JSON-RPC over HTTP', async () => {
    const started = await server.start();
    expect(started.running).toBe(true);
    expect(started.mcpUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);

    const response = await fetch(started.mcpUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {}
      })
    });

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.result.tools.map(tool => tool.name)).toEqual([
      'search_notes',
      'fetch_note',
      'add_note'
    ]);
  });

  test('stop closes the listener and clears URLs', async () => {
    await server.start();
    const stopped = await server.stop();

    expect(stopped).toEqual(expect.objectContaining({
      running: false,
      port: null,
      url: null,
      mcpUrl: null,
      sseUrl: null
    }));
  });
});
