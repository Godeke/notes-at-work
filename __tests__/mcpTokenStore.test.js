const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { McpTokenStore } = require('../src/mcpTokenStore');

describe('McpTokenStore', () => {
  let root;
  let tokenPath;
  let logger;

  const createStore = (safeStorage = {}) => new McpTokenStore({
    tokenPath,
    logger,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: value => Buffer.from(`encrypted:${value}`),
      decryptString: buffer => buffer.toString().replace('encrypted:', ''),
      ...safeStorage
    }
  });

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-mcp-token-'));
    tokenPath = path.join(root, 'mcp-token.enc');
    logger = { warn: jest.fn() };
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  test('returns the same token after a restart and stores only encrypted text', async () => {
    const token = await createStore().getToken();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(await createStore().getToken()).toBe(token);
    expect(await fs.readFile(tokenPath, 'utf8')).toBe(`encrypted:${token}`);
  });

  test('gives windows that start together the same token', async () => {
    const tokens = await Promise.all([createStore(), createStore(), createStore()].map(store => store.getToken()));
    expect(new Set(tokens).size).toBe(1);
    expect(await fs.readdir(root)).toEqual(['mcp-token.enc']);
  });

  test('replaces the token for every window', async () => {
    const otherWindow = createStore();
    const original = await otherWindow.getToken();
    const replacement = await createStore().resetToken();
    expect(replacement).not.toBe(original);
    expect(await otherWindow.getToken()).toBe(replacement);
  });

  test.each([
    ['cannot be decrypted', { decryptString: () => { throw new Error('locked'); } }],
    ['has an unexpected format', { decryptString: () => '' }]
  ])('creates a new token when the saved one %s', async (_, safeStorage) => {
    const original = await createStore().getToken();
    const token = await createStore(safeStorage).getToken();
    expect(token).not.toBe(original);
    expect(await createStore().getToken()).toBe(token);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['encryption is unavailable', { isEncryptionAvailable: () => false }],
    ['only plaintext storage is available', { getSelectedStorageBackend: () => 'basic_text' }]
  ])('keeps the token in memory when %s', async (_, safeStorage) => {
    const store = createStore(safeStorage);
    const token = await store.getToken();
    expect(await store.getToken()).toBe(token);
    await expect(fs.access(tokenPath)).rejects.toThrow('ENOENT');
    expect(await store.resetToken()).not.toBe(token);
  });

  test('still returns a usable token when it cannot be saved', async () => {
    tokenPath = path.join(root, 'missing-folder', 'mcp-token.enc');
    const store = createStore();
    const token = await store.getToken();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(await store.getToken()).toBe(token);
  });
});
