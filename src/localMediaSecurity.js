const path = require('path');
const { pathToFileURL } = require('url');
const { resolvePathWithinRoot } = require('./nativeFileSecurity');

const IMAGE_MEDIA_EXTENSIONS = new Set([
  '.avif', '.bmp', '.gif', '.jpeg', '.jpg', '.png', '.svg', '.webp'
]);

function resolveAttachmentMediaPath(collectionRoot, requestedPath) {
  const { fullPath, relativePath } = resolvePathWithinRoot(collectionRoot, requestedPath);
  const normalizedRelative = relativePath.replace(/\\/g, '/');
  if (!normalizedRelative.startsWith('data/attachments/')) {
    throw new Error('Local media must be stored in the collection attachment directory');
  }
  if (!IMAGE_MEDIA_EXTENSIONS.has(path.extname(fullPath).toLowerCase())) {
    throw new Error('Local media must use a supported image extension');
  }
  return {
    fullPath,
    relativePath,
    fileUrl: pathToFileURL(fullPath).href
  };
}

module.exports = {
  IMAGE_MEDIA_EXTENSIONS,
  resolveAttachmentMediaPath
};
