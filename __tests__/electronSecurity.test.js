const fs = require('fs');
const path = require('path');
const {
  createSecureWebPreferences,
  isTrustedIpcEvent
} = require('../src/electronSecurity');

describe('Electron security invariants', () => {
  test('uses an explicitly sandboxed, isolated renderer without Node integration', () => {
    expect(createSecureWebPreferences('C:/app/preload.js')).toMatchObject({
      preload: 'C:/app/preload.js',
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false
    });
  });

  test('accepts IPC only from the application main frame', () => {
    const mainFrame = { url: 'file:///C:/app/renderer/index.html', parent: null };
    const webContents = { mainFrame };
    const window = { isDestroyed: () => false, webContents };

    expect(isTrustedIpcEvent({ sender: webContents, senderFrame: mainFrame }, window)).toBe(true);
    expect(isTrustedIpcEvent({ sender: {}, senderFrame: mainFrame }, window)).toBe(false);
    expect(isTrustedIpcEvent({ sender: webContents, senderFrame: { url: mainFrame.url, parent: {} } }, window)).toBe(false);
    expect(isTrustedIpcEvent({ sender: webContents, senderFrame: mainFrame }, null)).toBe(false);
  });

  test('CSP disallows inline scripts and locks down active-content destinations', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
    const match = html.match(/Content-Security-Policy" content="([^"]+)"/i);

    expect(match).not.toBeNull();
    const csp = match[1];
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toMatch(/img-src data: notes-media:;/);
    expect(csp).not.toMatch(/file:/);
  });
});
