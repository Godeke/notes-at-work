const path = require('path');

const SAFE_NATIVE_OPEN_EXTENSIONS = new Set([
  '.avif', '.bmp', '.csv', '.gif', '.jpeg', '.jpg', '.md', '.pdf', '.png',
  '.svg', '.txt', '.webp'
]);

const BLOCKED_NATIVE_OPEN_EXTENSIONS = new Set([
  '.appref-ms', '.bat', '.cmd', '.com', '.cpl', '.exe', '.hta', '.inf',
  '.ins', '.isp', '.jar', '.jse', '.js', '.lnk', '.msc', '.msi', '.msp',
  '.mst', '.pif', '.ps1', '.reg', '.scr', '.sct', '.sh', '.url', '.vb',
  '.vbe', '.vbs', '.ws', '.wsc', '.wsf', '.wsh'
]);

function classifyNativeOpenPath(filePath) {
  const extension = path.extname(String(filePath || '')).toLowerCase();
  let disposition = 'confirm';
  if (SAFE_NATIVE_OPEN_EXTENSIONS.has(extension)) disposition = 'safe';
  if (BLOCKED_NATIVE_OPEN_EXTENSIONS.has(extension)) disposition = 'blocked';
  return { disposition, extension };
}

function resolvePathWithinRoot(rootPath, requestedPath) {
  if (typeof requestedPath !== 'string' || !requestedPath.trim() || requestedPath.includes('\0')) {
    throw new Error('Invalid collection-relative file path');
  }
  if (path.isAbsolute(requestedPath)) {
    throw new Error('File path must be collection-relative');
  }

  const root = path.resolve(rootPath);
  const fullPath = path.resolve(root, requestedPath);
  const relativePath = path.relative(root, fullPath);
  if (
    !relativePath ||
    relativePath === '..' ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  ) {
    throw new Error('File path resolves outside the active collection');
  }
  return { fullPath, relativePath };
}

module.exports = {
  BLOCKED_NATIVE_OPEN_EXTENSIONS,
  SAFE_NATIVE_OPEN_EXTENSIONS,
  classifyNativeOpenPath,
  resolvePathWithinRoot
};
