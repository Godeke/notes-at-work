const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const {
  createMediaRequestHandler,
  resolveAttachmentMediaPath,
  resolveNoteMedia
} = require('../src/localMediaSecurity');

describe('local attachment media security', () => {
  const collectionRoot = path.resolve('C:/workspace/collection');

  test.each([
    ['data/attachments/note/photo.png', 'notes-media://attachments/note/photo.png'],
    ['data\\attachments\\note\\photo.JPG', 'notes-media://attachments/note/photo.JPG'],
    ['data/attachments/note/my photo#1.png', 'notes-media://attachments/note/my%20photo%231.png']
  ])('allows image attachment path %p', (requestedPath, mediaUrl) => {
    expect(resolveAttachmentMediaPath(collectionRoot, requestedPath).mediaUrl).toBe(mediaUrl);
  });

  test('decodes addresses escaped by Markdown', () => {
    expect(resolveNoteMedia(collectionRoot, 'data/attachments/note/my%20photo.png').mediaUrl)
      .toBe('notes-media://attachments/note/my%20photo.png');
  });

  test.each([
    '../outside.png',
    '../../../../outside.png',
    '%2e%2e/outside.png',
    'data/attachments/../../outside.png',
    'data/attachments/%2e%2e/%2e%2e/outside.png',
    'data/attachments/..%5c..%5coutside.png',
    'data/notes/note.png',
    'data/attachments-other/image.png',
    'C:\\Users\\person\\secret.png',
    '/C:/Users/person/secret.png',
    '\\\\server\\share\\image.png',
    '//server/share/image.png',
    '%5C%5Cserver%5Cshare%5Cimage.png',
    'file:///C:/Users/person/secret.png',
    'file://server/share/image.png',
    'https://example.com/image.png',
    'data/attachments/note/payload.exe',
    'data/attachments/note/image.png.exe',
    'data/attachments/note/no-extension',
    '',
    undefined
  ])('rejects unsafe or unsupported media path %p', (requestedPath) => {
    expect(() => resolveNoteMedia(collectionRoot, requestedPath)).toThrow();
  });

  describe('media requests', () => {
    let base;
    let handle;

    beforeEach(async () => {
      base = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-media-'));
      const attachments = path.join(base, 'collection', 'data', 'attachments');
      await fs.mkdir(path.join(attachments, 'note'), { recursive: true });
      await fs.mkdir(path.join(base, 'outside'));
      await fs.writeFile(path.join(attachments, 'note', 'my photo.png'), 'inside');
      await fs.writeFile(path.join(attachments, 'note', 'notes.txt'), 'text');
      await fs.writeFile(path.join(base, 'outside', 'secret.png'), 'outside');
      // A junction needs no special Windows permission.
      await fs.symlink(path.join(base, 'outside'), path.join(attachments, 'linked'), 'junction');
      handle = createMediaRequestHandler(() => path.join(base, 'collection'));
    });

    afterEach(() => fs.rm(base, { recursive: true, force: true }));

    test('rejects oversized files and directories with image extensions', async () => {
      const dir = path.join(base, 'collection', 'data', 'attachments', 'note');
      await fs.mkdir(path.join(dir, 'folder.png'));
      const large = path.join(dir, 'large.png');
      await fs.writeFile(large, '');
      await fs.truncate(large, 10 * 1024 * 1024 + 1);
      for (const name of ['large.png', 'folder.png']) {
        expect((await handle({ url: 'notes-media://attachments/note/' + name })).status).toBe(404);
      }
    });

    test('serves an attachment image', async () => {
      const response = await handle({ url: 'notes-media://attachments/note/my%20photo.png' });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/png');
      expect(await response.text()).toBe('inside');
    });

    test.each([
      'notes-media://attachments/note/missing.png',
      'notes-media://attachments/note/notes.txt',
      'notes-media://attachments/linked/secret.png',
      'notes-media://attachments/..%2f..%2f..%2foutside%2fsecret.png',
      'notes-media://attachments/..%5c..%5c..%5coutside%5csecret.png',
      'notes-media://attachments/%',
      'notes-media://elsewhere/note/my%20photo.png'
    ])('refuses %p', async (url) => {
      expect((await handle({ url })).status).toBe(404);
    });
  });
});
