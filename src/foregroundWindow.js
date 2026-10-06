const { execFile } = require('child_process');

const declarations = 'using System; using System.Runtime.InteropServices; public class CaptureFocus { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }';

function runForegroundCommand(expression, execute = execFile) {
  const code = `Add-Type -TypeDefinition '${declarations}'; ${expression}`;
  const encoded = Buffer.from(code, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 5000, maxBuffer: 4096 }, (error, stdout) => {
        if (error) reject(error);
        else resolve(String(stdout).trim());
      });
  });
}

async function getForegroundWindow(platform = process.platform, execute = execFile) {
  if (platform !== 'win32') return null;
  const handle = await runForegroundCommand('[CaptureFocus]::GetForegroundWindow().ToInt64()', execute);
  return /^[1-9]\d*$/.test(handle) ? handle : null;
}

async function restoreForegroundWindow(handle, platform = process.platform, execute = execFile) {
  if (platform !== 'win32' || !/^[1-9]\d*$/.test(String(handle || ''))) return false;
  const result = await runForegroundCommand(`$captureHandle = [IntPtr]::new([long]${handle}); if ([CaptureFocus]::IsWindow($captureHandle)) { [CaptureFocus]::SetForegroundWindow($captureHandle) } else { $false }`, execute);
  return result.toLowerCase() === 'true';
}

module.exports = { getForegroundWindow, restoreForegroundWindow };
