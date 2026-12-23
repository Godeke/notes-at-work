const fs = require('fs').promises;
const path = require('path');
const { resolvePathWithinRoot } = require('./nativeFileSecurity');

// The page's content security policy allows images only from this scheme and
// data URLs, so a note can't make the app load any other local or network file.
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MEDIA_SCHEME = 'notes-media';
const MEDIA_HOST = 'attachments';
const ATTACHMENTS_PREFIX = 'data/attachments/';

const IMAGE_MEDIA_TYPES = {
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
};
const IMAGE_MEDIA_EXTENSIONS = new Set(Object.keys(IMAGE_MEDIA_TYPES));

function decodePath(requestedPath) {
  try {
    return decodeURIComponent(requestedPath);
  } catch {
    return requestedPath;
  }
}

function resolveAttachmentMediaPath(collectionRoot, requestedPath) {
  const { fullPath, relativePath } = resolvePathWithinRoot(collectionRoot, requestedPath);
  const normalizedRelative = relativePath.replace(/\\/g, '/');
  if (!normalizedRelative.startsWith(ATTACHMENTS_PREFIX)) {
    throw new Error('Local media must be stored in the collection attachment directory');
  }
  if (!IMAGE_MEDIA_EXTENSIONS.has(path.extname(fullPath).toLowerCase())) {
    throw new Error('Local media must use a supported image extension');
  }
  const mediaPath = normalizedRelative.slice(ATTACHMENTS_PREFIX.length)
    .split('/').map(encodeURIComponent).join('/');
  return {
    fullPath,
    relativePath,
    mediaUrl: `${MEDIA_SCHEME}://${MEDIA_HOST}/${mediaPath}`
  };
}

/** Resolves an image address as written in a note, where Markdown escapes spaces. */
function resolveNoteMedia(collectionRoot, source) {
  return resolveAttachmentMediaPath(
    collectionRoot,
    typeof source === 'string' ? decodePath(source) : source
  );
}

/** Reads the image behind a media URL, or throws if it is not a collection attachment. */
async function readAttachmentMedia(collectionRoot, mediaUrl) {
  const url = new URL(mediaUrl);
  if (url.protocol !== `${MEDIA_SCHEME}:` || url.host !== MEDIA_HOST) throw new Error('Unexpected media URL');
  const requestedPath = ATTACHMENTS_PREFIX + decodeURIComponent(url.pathname.slice(1));
  const { fullPath } = resolveAttachmentMediaPath(collectionRoot, requestedPath);

  // A link inside the attachments folder must not lead out of it.
  const [attachmentsRoot, realPath] = await Promise.all([
    fs.realpath(path.join(collectionRoot, ATTACHMENTS_PREFIX)),
    fs.realpath(fullPath)
  ]);
  resolvePathWithinRoot(attachmentsRoot, path.relative(attachmentsRoot, realPath));
  const contentType = IMAGE_MEDIA_TYPES[path.extname(realPath).toLowerCase()];
  if (!contentType) throw new Error('Local media must use a supported image extension');
  const file = await fs.open(realPath, 'r');
  try {
    const stat = await file.stat();
    const { size } = stat;
    if (!stat.isFile() || size > MAX_IMAGE_BYTES) throw new Error('Invalid attachment or image too large');
    // Bound the read even if a sync client grows the file after stat.
    const body = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await file.read(body, offset, size - offset, offset);
      if (!bytesRead) throw new Error('Attachment changed while reading');
      offset += bytesRead;
    }
    return { body, contentType };
  } finally {
    await file.close();
  }
}

function createMediaRequestHandler(getCollectionRoot) {
  return async (request) => {
    try {
      const { body, contentType } = await readAttachmentMedia(getCollectionRoot(), request.url);
      return new Response(body, {
        headers: {
          'content-type': contentType,
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff'
        }
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  };
}

module.exports = {
  IMAGE_MEDIA_EXTENSIONS,
  MEDIA_SCHEME,
  createMediaRequestHandler,
  readAttachmentMedia,
  resolveAttachmentMediaPath,
  resolveNoteMedia
};
