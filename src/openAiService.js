const fs = require('fs').promises;

class OpenAiService {
  constructor({ keyPath, safeStorage, fetchImpl = globalThis.fetch, env = process.env }) {
    Object.assign(this, { keyPath, safeStorage, fetchImpl, env });
    this.pending = null;
  }

  async getKey() {
    try {
      return this.safeStorage.decryptString(await fs.readFile(this.keyPath));
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Unable to unlock the saved API key. Save a new key or remove it.');
      return this.env.OPENAI_API_KEY || '';
    }
  }

  async status() {
    try { return { configured: Boolean(await this.getKey()) }; }
    catch (error) { return { configured: false, error: error.message }; }
  }

  async saveKey(key) {
    if (typeof key !== 'string' || !key.trim() || key.length > 1024 || /\s/.test(key.trim())) {
      throw new Error('Enter a valid API key.');
    }
    if (!this.safeStorage.isEncryptionAvailable() || this.safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
      throw new Error('Secure key storage is unavailable. Set OPENAI_API_KEY before launching the app instead.');
    }
    await fs.writeFile(this.keyPath, this.safeStorage.encryptString(key.trim()), { mode: 0o600 });
    return this.status();
  }

  async removeKey() {
    await fs.rm(this.keyPath, { force: true });
    return this.status();
  }

  cancel() { this.pending?.abort(); }

  async generate(payload) {
    const { prompt, text, model } = payload || {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 20000) throw new Error('Enter a prompt of up to 20,000 characters.');
    if (typeof text !== 'string' || !text.trim() || text.length > 500000) throw new Error('Choose note text of up to 500,000 characters.');
    if (typeof model !== 'string' || !/^[a-zA-Z0-9._:-]{1,100}$/.test(model)) throw new Error('Enter a valid model name.');
    if (this.pending) throw new Error('An OpenAI request is already running.');
    const controller = new AbortController();
    this.pending = controller;
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      const key = await this.getKey();
      if (!key) throw new Error('Configure an OpenAI API key first.');
      let response;
      try {
        response = await this.fetchImpl('https://api.openai.com/v1/responses', {
          method: 'POST', signal: controller.signal,
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, instructions: prompt, input: text, store: false, max_output_tokens: 8192 })
        });
      } catch (_) { throw new Error(controller.signal.aborted ? 'Request canceled or timed out.' : 'Unable to reach OpenAI. Check your connection.'); }
      if (!response.ok) {
        const messages = { 401: 'API key rejected. Check your key.', 403: 'This API project cannot access the requested model.', 429: 'Rate limit or API credit limit reached. Check your OpenAI billing and limits.' };
        throw new Error(messages[response.status] || `OpenAI request failed (HTTP ${response.status}). Check the model name and try again.`);
      }
      const data = await response.json();
      if (data.status !== 'completed') throw new Error('OpenAI did not complete the response. Try a shorter request or another model.');
      const result = (data.output || []).filter(item => item.type === 'message')
        .flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('\n');
      if (!result.trim()) throw new Error('OpenAI returned no text response.');
      return { text: result };
    } finally {
      clearTimeout(timer);
      this.pending = null;
    }
  }
}

module.exports = { OpenAiService };
