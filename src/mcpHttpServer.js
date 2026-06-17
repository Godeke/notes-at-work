const http = require('http');
const crypto = require('crypto');
const { NotesMcpServer, getToolDefinitions } = require('./mcpNotesServer');

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 37987;

function jsonResponse(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

function textResponse(res, statusCode, body) {
  res.writeHead(statusCode, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createMcpHttpServer(options = {}) {
  const host = options.host || DEFAULT_HOST;
  const requestedPort = Number(options.port || process.env.NOTES_AT_WORK_MCP_PORT || DEFAULT_PORT);
  const serviceProvider = options.serviceProvider;
  const sessions = new Map();
  let server = null;
  let currentPort = null;

  if (typeof serviceProvider !== 'function') {
    throw new Error('serviceProvider is required');
  }

  const getStatus = () => {
    const running = Boolean(server && server.listening);
    const baseUrl = running ? `http://${host}:${currentPort}` : null;
    return {
      running,
      host,
      port: running ? currentPort : null,
      url: baseUrl,
      mcpUrl: baseUrl ? `${baseUrl}/mcp` : null,
      sseUrl: baseUrl ? `${baseUrl}/sse` : null,
      tools: getToolDefinitions().map(tool => tool.name)
    };
  };

  const createRequestServer = () => http.createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url || '/', `http://${req.headers.host || `${host}:${currentPort || requestedPort}`}`);

      if (req.method === 'GET' && requestUrl.pathname === '/status') {
        jsonResponse(res, 200, getStatus());
        return;
      }

      if (req.method === 'GET' && requestUrl.pathname === '/sse') {
        const sessionId = crypto.randomUUID();
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive'
        });
        res.write(`event: endpoint\ndata: /messages?sessionId=${encodeURIComponent(sessionId)}\n\n`);
        sessions.set(sessionId, res);
        req.on('close', () => {
          sessions.delete(sessionId);
        });
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/messages') {
        const sessionId = requestUrl.searchParams.get('sessionId');
        const session = sessionId ? sessions.get(sessionId) : null;
        if (!session) {
          jsonResponse(res, 404, { error: 'Unknown MCP SSE session' });
          return;
        }

        const body = await readRequestBody(req);
        const message = JSON.parse(body);
        const mcpServer = new NotesMcpServer({ service: serviceProvider() });
        const response = await mcpServer.handleRequest(message);
        if (response) {
          session.write(`event: message\ndata: ${JSON.stringify(response)}\n\n`);
        }
        jsonResponse(res, 202, { ok: true });
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/mcp') {
        const body = await readRequestBody(req);
        const message = JSON.parse(body);
        const mcpServer = new NotesMcpServer({ service: serviceProvider() });
        const response = await mcpServer.handleRequest(message);
        if (!response) {
          res.writeHead(202);
          res.end();
          return;
        }
        jsonResponse(res, 200, response);
        return;
      }

      textResponse(res, 404, 'Not found');
    } catch (error) {
      jsonResponse(res, 500, {
        error: error.message || 'MCP HTTP server error'
      });
    }
  });

  const listen = (port) => new Promise((resolve, reject) => {
    server = createRequestServer();
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      currentPort = server.address().port;
      resolve(getStatus());
    });
  });

  return {
    getStatus,
    async start() {
      if (server && server.listening) return getStatus();
      try {
        return await listen(requestedPort);
      } catch (error) {
        if (error.code === 'EADDRINUSE' && !process.env.NOTES_AT_WORK_MCP_PORT) {
          return listen(0);
        }
        throw error;
      }
    },
    async stop() {
      sessions.forEach((session) => {
        try {
          session.end();
        } catch {
          // Ignore closed SSE sockets.
        }
      });
      sessions.clear();

      if (!server || !server.listening) {
        server = null;
        currentPort = null;
        return getStatus();
      }

      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
      server = null;
      currentPort = null;
      return getStatus();
    }
  };
}

module.exports = {
  createMcpHttpServer,
  DEFAULT_HOST,
  DEFAULT_PORT
};
