const crypto = require('crypto');
const fs = require('fs').promises;
const net = require('net');
const path = require('path');
const os = require('os');
const { setTimeout: delay } = require('timers/promises');

async function collectionKey(folder) {
  const canonical = await fs.realpath(path.resolve(folder));
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

// The OS arbitrates simultaneous binds and drops the endpoint on process exit.
// No lock files in the collection (which may be synced to another computer).
function endpoint(key) {
  const id = crypto.createHash('sha256').update(key).digest('hex').slice(0, 40);
  if (process.platform === 'win32') return `\\\\.\\pipe\\notes-at-work-${id}`;
  if (process.platform === 'linux') return `\0notes-at-work-${id}`;
  return path.join(os.tmpdir(), `naw-${id}.sock`);
}

function tryLock(key, focus) {
  return new Promise((resolve, reject) => {
    const server = net.createServer(socket => {
      socket.on('error', () => {});
      socket.setTimeout(3000, () => socket.destroy());
      socket.once('data', data => {
        // Secondary windows stay connected to detect launcher exit.
        if (data[0] === 2) {
          socket.setTimeout(0);
          return;
        }
        const opened = data[0] === 1 && focus && focus() !== false;
        socket.end(Buffer.from([opened ? 1 : 0]));
      });
    });
    server.once('error', error => {
      if (error.code === 'EADDRINUSE') resolve(null);
      else reject(error);
    });
    server.listen(endpoint(key), () => resolve(() => server.close()));
  });
}

function focusOwner(key) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(endpoint(key), () => socket.write(Buffer.from([1])));
    socket.setTimeout(3000, () => socket.destroy(new Error('Collection window did not respond.')));
    socket.on('error', reject);
    socket.once('close', () => reject(new Error('Collection window closed before responding.')));
    socket.once('data', data => {
      socket.destroy();
      resolve(data[0] === 1);
    });
  });
}

async function followLauncher(key, focus, onTakeover) {
  try {
    if (await tryLock(key, focus)) return onTakeover();
    const socket = net.connect(endpoint(key), () => socket.write(Buffer.from([2])));
    socket.on('error', () => {});
    socket.once('close', () => followLauncher(key, focus, onTakeover));
  } catch (error) {
    console.warn('Unable to take over application launches:', error.message);
  }
}

async function claimWindow(key, focus) {
  for (let attempt = 0; ; attempt++) {
    const release = await tryLock(key, focus);
    if (release) return release;
    try {
      if (await focusOwner(key)) return null;
      throw new Error('Collection is busy. Please try again in a moment.');
    } catch (error) {
      // The owner may exit between our bind and connect, especially on Windows.
      if (attempt >= 3 || !['ENOENT', 'ECONNREFUSED', 'ECONNRESET'].includes(error.code)) throw error;
      await delay(25);
    }
  }
}

// Serialize the read/modify/write of the small shared recent-collections list.
async function withConfigLock(configPath, operation) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const release = await tryLock('config:' + configPath);
    if (release) {
      try { return await operation(); } finally { release(); }
    }
    await delay(25);
  }
  throw new Error('The collection settings are busy. Please try again.');
}

module.exports = { collectionKey, tryLock, claimWindow, followLauncher, withConfigLock };
