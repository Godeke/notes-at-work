const { checkForUpdate, isNewerVersion } = require('../src/updateChecker');

describe('updateChecker', () => {
  const release = (body, status = 200) => jest.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body });

  test.each([
    ['2.2.0', '2.1.1', true],
    ['v2.10.0', '2.9.9', true],
    ['3.0.0', '2.9.9', true],
    ['2.1.1', '2.1.1', false],
    ['2.1.0', '2.1.1', false],
    ['1.10.0', '2.0.1', false],
    ['2.2.0-beta.1', '2.1.1', false],
    [undefined, '2.1.1', false]
  ])('compares %s with %s', (candidate, current, expected) => {
    expect(isNewerVersion(candidate, current)).toBe(expected);
  });

  test('returns the newer version and its page on GitHub', async () => {
    const fetchImpl = release({ tag_name: 'v2.3.0', html_url: 'https://attacker.example/' });
    expect(await checkForUpdate({ currentVersion: '2.2.0', fetchImpl })).toEqual({
      version: '2.3.0',
      pageUrl: 'https://github.com/Godeke/notes-at-work/releases/tag/v2.3.0'
    });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.github.com/repos/Godeke/notes-at-work/releases/latest');
  });

  test('returns null when up to date', async () => {
    expect(await checkForUpdate({ currentVersion: '2.2.0', fetchImpl: release({ tag_name: 'v2.2.0' }) })).toBeNull();
  });

  test('reports failed and unexpected responses', async () => {
    await expect(checkForUpdate({ currentVersion: '2.2.0', fetchImpl: release({}, 403) })).rejects.toThrow('403');
    await expect(checkForUpdate({ currentVersion: '2.2.0', fetchImpl: release({ tag_name: '../evil' }) })).rejects.toThrow('unexpected version');
  });
});
