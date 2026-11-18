const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { OpenAiService } = require('../src/openAiService');

describe('OpenAI service', () => {
  let root, service, fetchImpl;
  const payload = { model: 'test-model', prompt: 'Summarize', text: 'Selected note text' };
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-ai-'));
    fetchImpl = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'completed', output: [
      { type: 'reasoning', content: [] },
      { type: 'message', content: [{ type: 'output_text', text: 'Summary' }] }
    ] }) });
    service = new OpenAiService({ keyPath: path.join(root, 'key.enc'), fetchImpl,
      env: { OPENAI_API_KEY: 'test-secret' }, safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: key => Buffer.from(`encrypted:${key}`),
        decryptString: buffer => buffer.toString().replace('encrypted:', '')
      } });
  });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
  test('sends only supplied text and prompt, disables response storage, extracts text', async () => {
    expect(await service.generate(payload)).toEqual({ text: 'Summary' });
    const [url, request] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(JSON.parse(request.body)).toEqual({ model: 'test-model', instructions: 'Summarize', input: 'Selected note text', store: false, max_output_tokens: 8192 });
    expect(request.headers.Authorization).toBe('Bearer test-secret');
  });
  test('stores encrypted keys and returns only configuration status', async () => {
    expect(await service.saveKey('new-secret')).toEqual({ configured: true });
    expect(await fs.readFile(service.keyPath, 'utf8')).toBe('encrypted:new-secret');
    expect(await service.getKey()).toBe('new-secret');
    await service.removeKey();
    expect(await service.getKey()).toBe('test-secret');
  });
  test('refuses plaintext encryption backend', async () => {
    service.safeStorage.getSelectedStorageBackend = () => 'basic_text';
    await expect(service.saveKey('secret')).rejects.toThrow('Secure key storage');
  });
  test('validates input before network activity', async () => {
    await expect(service.generate({ ...payload, prompt: '' })).rejects.toThrow('prompt');
    await expect(service.generate({ ...payload, text: '' })).rejects.toThrow('note text');
    await expect(service.generate({ ...payload, model: '' })).rejects.toThrow('model');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  test('handles API limits without exposing server error data', async () => {
    fetchImpl.mockResolvedValue({ ok: false, status: 429 });
    await expect(service.generate(payload)).rejects.toThrow('credit limit');
    expect(service.pending).toBeNull();
  });
  test('rejects incomplete responses', async () => {
    fetchImpl.mockResolvedValue({ ok: true, json: async () => ({ status: 'incomplete' }) });
    await expect(service.generate(payload)).rejects.toThrow('did not complete');
  });
  test('cancels pending requests and prevents duplicate submissions', async () => {
    let started;
    const ready = new Promise(resolve => { started = resolve; });
    fetchImpl.mockImplementation((_, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
      started();
    }));
    const pending = service.generate(payload);
    await ready;
    await expect(service.generate(payload)).rejects.toThrow('already running');
    service.cancel();
    await expect(pending).rejects.toThrow('canceled');
    expect(service.pending).toBeNull();
  });
});
