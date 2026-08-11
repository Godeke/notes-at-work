const path = require('path');
const { resolveAttachmentMediaPath } = require('../src/localMediaSecurity');

describe('local attachment media security', () => {
  const collectionRoot = path.resolve('C:/workspace/collection');

  test.each([
    'data/attachments/note/photo.png',
    'data\\attachments\\note\\photo.JPG',
    'data/attachments/note/diagram.svg'
  ])('allows image attachment path %p', (requestedPath) => {
    const result = resolveAttachmentMediaPath(collectionRoot, requestedPath);
    expect(result.relativePath.replace(/\\/g, '/')).toBe(requestedPath.replace(/\\/g, '/'));
    expect(result.fileUrl).toMatch(/^file:\/\/\//);
  });

  test.each([
    '../outside.png',
    'data/attachments/../../outside.png',
    'data/notes/note.png',
    'C:\\Users\\person\\secret.png',
    '\\\\server\\share\\image.png',
    'data/attachments/note/payload.exe',
    'data/attachments/note/image.png.exe',
    'data/attachments/note/no-extension'
  ])('rejects unsafe or unsupported media path %p', (requestedPath) => {
    expect(() => resolveAttachmentMediaPath(collectionRoot, requestedPath))
      .toThrow(/attachment|collection-relative|outside|image/i);
  });
});
