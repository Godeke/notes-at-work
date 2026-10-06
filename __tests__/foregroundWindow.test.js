const { getForegroundWindow, restoreForegroundWindow } = require('../src/foregroundWindow');

test('uses a hidden bounded process and validates native handle output', async () => {
  const execute = jest.fn((program, args, options, callback) => callback(null, '12345\r\n'));
  expect(await getForegroundWindow('win32', execute)).toBe('12345');
  const [program, args, options] = execute.mock.calls[0];
  expect(program).toBe('powershell.exe');
  expect(args).toContain('Hidden');
  expect(options).toMatchObject({ windowsHide: true, timeout: 5000 });
  expect(Buffer.from(args[args.length - 1], 'base64').toString('utf16le')).toContain('GetForegroundWindow');
});

test('restores only validated handles and reports native failure', async () => {
  const execute = jest.fn((program, args, options, callback) => callback(null, 'False'));
  expect(await restoreForegroundWindow('12345', 'win32', execute)).toBe(false);
  expect(await restoreForegroundWindow('1; malicious', 'win32', execute)).toBe(false);
  expect(await getForegroundWindow('linux', execute)).toBeNull();
  expect(execute).toHaveBeenCalledTimes(1);
});
