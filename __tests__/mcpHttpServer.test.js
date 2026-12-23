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
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${server.getAuthToken()}`
      },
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

  test('rejects missing authentication without processing MCP requests', async () => {
    const started = await server.start();
    const response = await fetch(started.mcpUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
    });

    expect(response.status).toBe(401);
  });

  test('rejects browser origins and non-JSON request bodies', async () => {
    const started = await server.start();
    const authorization = `Bearer ${server.getAuthToken()}`;
    const invalidOrigin = await fetch(started.mcpUrl, {
      method: 'POST',
      headers: {
        authorization,
        'content-type': 'application/json',
        origin: 'https://attacker.example'
      },
      body: '{}'
    });
    const invalidContentType = await fetch(started.mcpUrl, {
      method: 'POST',
      headers: { authorization, 'content-type': 'text/plain' },
      body: '{}'
    });

    expect(invalidOrigin.status).toBe(403);
    expect(invalidContentType.status).toBe(415);
  });

  test('rate limits repeated authorized requests', async () => {
    await server.stop();
    server = createMcpHttpServer({
      port: 0,
      serviceProvider: () => service,
      rateLimitMax: 1,
      rateLimitWindowMs: 60_000
    });
    const started = await server.start();
    const request = () => fetch(started.mcpUrl, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${server.getAuthToken()}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: {} })
    });

    expect((await request()).status).toBe(200);
    expect((await request()).status).toBe(429);
  });

  test('propagates authentication to the SSE messages endpoint', async () => {
    const started = await server.start();
    const token = server.getAuthToken();
    const response = await fetch(`${started.sseUrl}?token=${encodeURIComponent(token)}`);
    const reader = response.body.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    const firstEvent = Buffer.from(value).toString('utf8');

    expect(response.status).toBe(200);
    expect(firstEvent).toContain(`token=${encodeURIComponent(token)}`);
  });

  test('rejects oversized request bodies with a client error', async () => {
    const started = await server.start();
    const response = await fetch(started.mcpUrl, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${server.getAuthToken()}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ payload: 'x'.repeat(1024 * 1024) })
    });

    expect(response.status).toBe(413);
  });

  test('bounds concurrent SSE sessions', async () => {
    await server.stop();
    server = createMcpHttpServer({
      port: 0,
      serviceProvider: () => service,
      maxSessions: 1
    });
    const started = await server.start();
    const token = server.getAuthToken();
    const first = await fetch(`${started.sseUrl}?token=${encodeURIComponent(token)}`);
    const second = await fetch(`${started.sseUrl}?token=${encodeURIComponent(token)}`);

    expect(first.status).toBe(200);
    expect(second.status).toBe(503);
    await first.body.cancel();
  });

  test('replacing the token rejects the old one and ends open sessions', async () => {
    const started = await server.start();
    const oldToken = server.getAuthToken();
    const request = token => fetch(started.mcpUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: {} })
    });
    const stream = await fetch(`${started.sseUrl}?token=${oldToken}`);

    server.setAuthToken('replacement-token');

    await stream.text(); // Resolves only when the server closes the stream.
    expect((await request(oldToken)).status).toBe(401);
    expect((await request('replacement-token')).status).toBe(200);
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
