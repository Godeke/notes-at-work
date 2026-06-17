#!/usr/bin/env node

const { NotesMcpServer } = require('../src/mcpNotesServer');

const originalConsole = { ...console };
console.log = (...args) => originalConsole.error(...args);
console.info = (...args) => originalConsole.error(...args);
console.warn = (...args) => originalConsole.error(...args);
console.error = (...args) => originalConsole.error(...args);

const server = new NotesMcpServer();
let inputBuffer = Buffer.alloc(0);

function writeMessage(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
}

function findHeaderEnd(buffer) {
  const marker = Buffer.from('\r\n\r\n');
  return buffer.indexOf(marker);
}

function readContentLength(header) {
  const lines = header.split(/\r\n/);
  for (const line of lines) {
    const match = /^Content-Length:\s*(\d+)$/i.exec(line);
    if (match) return Number(match[1]);
  }
  return null;
}

async function handleBody(body) {
  let message;
  try {
    message = JSON.parse(body);
  } catch (error) {
    writeMessage({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32700,
        message: `Parse error: ${error.message}`
      }
    });
    return;
  }

  const response = await server.handleRequest(message);
  if (response) {
    writeMessage(response);
  }
}

async function drainMessages() {
  while (true) {
    const headerEnd = findHeaderEnd(inputBuffer);
    if (headerEnd === -1) return;

    const header = inputBuffer.slice(0, headerEnd).toString('ascii');
    const contentLength = readContentLength(header);
    if (!Number.isFinite(contentLength)) {
      throw new Error('Missing Content-Length header');
    }

    const bodyStart = headerEnd + 4;
    const bodyEnd = bodyStart + contentLength;
    if (inputBuffer.length < bodyEnd) return;

    const body = inputBuffer.slice(bodyStart, bodyEnd).toString('utf8');
    inputBuffer = inputBuffer.slice(bodyEnd);
    await handleBody(body);
  }
}

process.stdin.on('data', (chunk) => {
  inputBuffer = Buffer.concat([inputBuffer, chunk]);
  drainMessages().catch((error) => {
    originalConsole.error('MCP server error:', error);
    process.exitCode = 1;
  });
});

process.stdin.on('end', () => {
  process.exit(0);
});
