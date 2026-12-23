const crypto = require('crypto');
const fs = require('fs').promises;

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

function createToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Keeps the MCP bearer token between app restarts, encrypted by the operating
 * system. Without secure storage, the token lasts only until the app closes.
 */
class McpTokenStore {
  constructor({ tokenPath, safeStorage, logger = console }) {
    Object.assign(this, { tokenPath, safeStorage, logger });
    this.sessionToken = null;
  }

  canPersist() {
    return this.safeStorage.isEncryptionAvailable() &&
      this.safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
  }

  async getToken() {
    if (this.sessionToken) return this.sessionToken;
    if (!this.canPersist()) {
      this.logger.warn('MCP-TOKEN: secure storage is unavailable; the token will change when the app restarts');
      this.sessionToken = createToken();
      return this.sessionToken;
    }

    try {
      return await this.readToken();
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this.logger.warn(`MCP-TOKEN: could not read the saved token, creating a new one: ${error.message}`);
        return this.resetToken();
      }
    }

    const token = createToken();
    try {
      // Another window may be creating the token too; the first one wins.
      await this.writeToken(token, fs.link);
      return token;
    } catch (error) {
      if (error.code === 'EEXIST') return this.readToken();
      return this.keepForSession(token, error);
    }
  }

  async resetToken() {
    const token = createToken();
    if (!this.canPersist()) {
      this.sessionToken = token;
      return token;
    }
    try {
      await this.writeToken(token, fs.rename);
      this.sessionToken = null;
      return token;
    } catch (error) {
      return this.keepForSession(token, error);
    }
  }

  keepForSession(token, error) {
    this.logger.warn(`MCP-TOKEN: could not save the token; it will change when the app restarts: ${error.message}`);
    this.sessionToken = token;
    return token;
  }

  async readToken() {
    const token = this.safeStorage.decryptString(await fs.readFile(this.tokenPath));
    if (!TOKEN_PATTERN.test(token)) throw new Error('unexpected token format');
    return token;
  }

  // Publishing a finished file keeps other windows from reading half a token.
  // fs.link fails if the token file exists; fs.rename replaces it.
  async writeToken(token, publish) {
    const pendingPath = `${this.tokenPath}.${crypto.randomUUID()}.tmp`;
    try {
      await fs.writeFile(pendingPath, this.safeStorage.encryptString(token), { mode: 0o600 });
      await publish(pendingPath, this.tokenPath);
    } finally {
      await fs.rm(pendingPath, { force: true });
    }
  }
}

module.exports = { McpTokenStore };
