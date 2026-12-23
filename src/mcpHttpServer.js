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
    let tooLarge = false;

    req.on('data', (chunk) => {
      if (tooLarge) return;
      total += chunk.length;
      if (total > maxBytes) {
        tooLarge = true;
        const error = new Error('Request body too large');
        error.code = 'REQUEST_TOO_LARGE';
        reject(error);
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
  const trackRequest = options.trackRequest || (request => request);
  let authToken = options.authToken || crypto.randomBytes(32).toString('hex');
  const rateLimitMax = Number(options.rateLimitMax || 120);
  const rateLimitWindowMs = Number(options.rateLimitWindowMs || 60_000);
  const maxSessions = Number(options.maxSessions || 16);
  const sessionIdleTimeoutMs = Number(options.sessionIdleTimeoutMs || 30 * 60_000);
  const sessions = new Map();
  const requestCounts = new Map();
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
      tools: getToolDefinitions().map(tool => tool.name),
      authRequired: true
    };
  };

  const hasValidToken = (req, requestUrl) => {
    const authorization = String(req.headers.authorization || '');
    const supplied = authorization.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length)
      : requestUrl.searchParams.get('token') || '';
    const expectedBuffer = Buffer.from(authToken);
    const suppliedBuffer = Buffer.from(supplied);
    return suppliedBuffer.length === expectedBuffer.length &&
      crypto.timingSafeEqual(suppliedBuffer, expectedBuffer);
  };

  const isAllowedHost = (req) => {
    const hostHeader = String(req.headers.host || '').toLowerCase();
    const port = currentPort || requestedPort;
    return hostHeader === `${host.toLowerCase()}:${port}` || hostHeader === `localhost:${port}`;
  };

  const isAllowedOrigin = (req) => {
    const origin = req.headers.origin;
    if (!origin) return true;
    const port = currentPort || requestedPort;
    return origin === `http://${host}:${port}` || origin === `http://localhost:${port}`;
  };

  const isRateLimited = (req) => {
    const key = req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const current = requestCounts.get(key);
    if (!current || now - current.startedAt >= rateLimitWindowMs) {
      requestCounts.set(key, { count: 1, startedAt: now });
      return false;
    }
    current.count += 1;
    return current.count > rateLimitMax;
  };

  const createRequestServer = () => http.createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url || '/', `http://${req.headers.host || `${host}:${currentPort || requestedPort}`}`);

      if (req.method === 'GET' && requestUrl.pathname === '/status') {
        jsonResponse(res, 200, getStatus());
        return;
      }

      if (!isAllowedHost(req)) {
        textResponse(res, 400, 'Invalid host');
        return;
      }
      if (!isAllowedOrigin(req)) {
        textResponse(res, 403, 'Origin not allowed');
        return;
      }
      if (!hasValidToken(req, requestUrl)) {
        textResponse(res, 401, 'Authentication required');
        return;
      }
      if (isRateLimited(req)) {
        textResponse(res, 429, 'Too many requests');
        return;
      }
      if (req.method === 'POST' && !/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type'] || ''))) {
        textResponse(res, 415, 'Content-Type must be application/json');
        return;
      }

      if (req.method === 'GET' && requestUrl.pathname === '/sse') {
        if (sessions.size >= maxSessions) {
          textResponse(res, 503, 'Too many active sessions');
          return;
        }
        const sessionId = crypto.randomUUID();
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive'
        });
        res.write(
          `event: endpoint\ndata: /messages?sessionId=${encodeURIComponent(sessionId)}` +
          `&token=${encodeURIComponent(authToken)}\n\n`
        );
        const idleTimer = setTimeout(() => res.end(), sessionIdleTimeoutMs);
        idleTimer.unref?.();
        sessions.set(sessionId, { res, idleTimer });
        req.on('close', () => {
          clearTimeout(idleTimer);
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
        const response = await trackRequest(mcpServer.handleRequest(message));
        if (response) {
          session.res.write(`event: message\ndata: ${JSON.stringify(response)}\n\n`);
        }
        jsonResponse(res, 202, { ok: true });
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/mcp') {
        const body = await readRequestBody(req);
        const message = JSON.parse(body);
        const mcpServer = new NotesMcpServer({ service: serviceProvider() });
        const response = await trackRequest(mcpServer.handleRequest(message));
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
      const statusCode = error.code === 'REQUEST_TOO_LARGE' ? 413 :
        error instanceof SyntaxError ? 400 : 500;
      jsonResponse(res, statusCode, {
        error: statusCode >= 500 ? 'MCP HTTP server error' : error.message
      });
    }
  });

  const endSessions = () => {
    sessions.forEach((session) => {
      try {
        clearTimeout(session.idleTimer);
        session.res.end();
      } catch {
        // Ignore closed SSE sockets.
      }
    });
    sessions.clear();
  };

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
    getAuthToken() {
      return authToken;
    },
    // Clients connected with the previous token are disconnected.
    setAuthToken(token) {
      if (!token) throw new Error('An auth token is required');
      authToken = token;
      endSessions();
    },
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
      endSessions();
      requestCounts.clear();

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
