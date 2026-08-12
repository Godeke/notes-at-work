const path = require('path');
const {
  classifyNativeOpenPath,
  resolvePathWithinRoot
} = require('../src/nativeFileSecurity');

describe('native file opening security policy', () => {
  test.each([
    ['photo.PNG', 'safe'],
    ['notes.txt', 'safe'],
    ['manual.pdf', 'safe'],
    ['archive.exe', 'blocked'],
    ['setup.CMD', 'blocked'],
    ['shortcut.lnk', 'blocked'],
    ['payload.ps1', 'blocked'],
    ['invoice.pdf.exe', 'blocked'],
    ['unknown.custom', 'confirm'],
    ['README', 'confirm']
  ])('classifies %s as %s', (filename, expected) => {
    expect(classifyNativeOpenPath(filename)).toMatchObject({ disposition: expected });
  });

  test('resolves a valid nested file beneath the collection root', () => {
    const root = path.resolve('C:/workspace/collection');
    const result = resolvePathWithinRoot(root, 'data/attachments/note/file.pdf');

    expect(result.relativePath.replace(/\\/g, '/')).toBe('data/attachments/note/file.pdf');
    expect(result.fullPath).toBe(path.resolve(root, 'data/attachments/note/file.pdf'));
  });

  test.each([
    '../outside.exe',
    '..\\outside.exe',
    'C:\\Windows\\System32\\calc.exe',
    '\\\\server\\share\\payload.exe',
    'bad\0name.txt'
  ])('rejects unsafe native-open path %p', (requestedPath) => {
    expect(() => resolvePathWithinRoot('C:/workspace/collection', requestedPath))
      .toThrow(/collection-relative|outside.*collection|invalid/i);
  });
});
