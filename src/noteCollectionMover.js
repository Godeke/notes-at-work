const fs = require('fs').promises;
const { constants } = require('fs');
const path = require('path');
const { resolvePathWithinRoot } = require('./nativeFileSecurity');

async function assertSafePath(root, fullPath) {
  const relative = path.relative(root, fullPath);
  resolvePathWithinRoot(root, relative);
  let current = root;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    try {
      if ((await fs.lstat(current)).isSymbolicLink()) {
        throw new Error('Moving notes through symbolic links is not supported');
      }
    } catch (error) {
      if (error.code === 'ENOENT') break;
      throw error;
    }
  }
}

async function exists(filePath) {
  try { await fs.lstat(filePath); return true; } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function directorySnapshot(root, directory) {
  await assertSafePath(root, directory);
  if (!await exists(directory)) return null;
  const entries = [];
  const visit = async current => {
    for (const name of (await fs.readdir(current)).sort()) {
      const candidate = path.join(current, name);
      await assertSafePath(root, candidate);
      const stat = await fs.lstat(candidate);
      entries.push([path.relative(directory, candidate), stat.size, stat.mtimeMs]);
      if (stat.isDirectory()) await visit(candidate);
    }
  };
  await visit(directory);
  return JSON.stringify(entries);
}

// Copy first, persist both indexes, and remove the source note only after success.
// Exclusive destination writes ensure a move never overwrites another note.
async function moveNoteToCollection(source, target, relPath, expectedFreshness = null) {
  if (source.isVirtualIncompleteTasksPath(relPath)) throw new Error('Select a regular note to move');
  const sourceRoot = await fs.realpath(source.collectionRoot);
  const targetRoot = await fs.realpath(target.collectionRoot);
  const separation = path.relative(sourceRoot, targetRoot);
  const reverseSeparation = path.relative(targetRoot, sourceRoot);
  const outside = value => value === '..' || value.startsWith(`..${path.sep}`) || path.isAbsolute(value);
  if (!outside(separation) || !outside(reverseSeparation)) {
    throw new Error('Choose a different, non-overlapping collection');
  }
  const { fullPath, relPath: normalizedPath } = source.resolveCollectionNotePath(relPath);
  const noteRelative = path.relative(source.settings.notes_directory, fullPath);
  const destination = resolvePathWithinRoot(target.settings.notes_directory, noteRelative).fullPath;
  resolvePathWithinRoot(source.settings.notes_directory, noteRelative);
  await assertSafePath(source.collectionRoot, fullPath);
  await assertSafePath(target.collectionRoot, destination);
  const slug = path.basename(fullPath, '.md');
  const destinationRel = target.toCollectionRelative(destination);
  const original = await fs.readFile(fullPath);
  if (expectedFreshness) {
    const snapshot = await source.readRawNoteSnapshot(normalizedPath);
    if (expectedFreshness.saveToken !== snapshot.freshness.saveToken) {
      throw new Error('The note changed on disk. Reload it before moving');
    }
  }
  const targetNotes = await target.indexManager.listMarkdownFiles();
  if (targetNotes.some(file => path.basename(file, '.md').toLowerCase() === slug.toLowerCase())) {
    throw new Error(`The destination already contains a note named ${slug}. Rename the note before moving`);
  }
  const directories = [
    [path.join(source.settings.attachments_directory, slug), path.join(target.settings.attachments_directory, slug)],
    [source.revisionStore.getNoteHistoryDir(normalizedPath), target.revisionStore.getNoteHistoryDir(destinationRel)]
  ];
  for (const [from, to] of directories) {
    await assertSafePath(source.collectionRoot, from);
    await assertSafePath(target.collectionRoot, to);
    if (await exists(to)) throw new Error(`The destination already has attachments or history for ${slug}`);
  }
  // Rebuild the inactive destination so its index also includes externally added notes.
  await target.indexManager.rebuildIndexes();
  const sourceState = source.indexManager.serializeState();
  const targetState = target.indexManager.serializeState();
  const directoryStates = await Promise.all(directories.map(([from]) => directorySnapshot(source.collectionRoot, from)));
  const createdDirectories = [];
  let createdNote = false;
  try {
    for (const [from, to] of directories) {
      if (!await exists(from)) continue;
      await fs.mkdir(path.dirname(to), { recursive: true });
      await fs.mkdir(to); // Reserve the directory without merging existing data.
      createdDirectories.push([from, to]);
      for (const entry of await fs.readdir(from)) {
        await fs.cp(path.join(from, entry), path.join(to, entry), {
          recursive: true, force: false, errorOnExist: true,
          filter: async candidate => {
            await assertSafePath(source.collectionRoot, candidate);
            return true;
          }
        });
      }
    }
    const historyDir = target.revisionStore.getNoteHistoryDir(destinationRel);
    if (createdDirectories.some(([, to]) => to === historyDir)) {
      const manifest = await target.revisionStore.loadManifest(destinationRel);
      manifest.relPath = destinationRel;
      await target.revisionStore.saveManifest(destinationRel, manifest);
    }
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.copyFile(fullPath, destination, constants.COPYFILE_EXCL);
    createdNote = true;
    if (!(await fs.readFile(destination)).equals(original)) throw new Error('The note changed while moving. Please retry');
    const { metadata, content } = await target.fileManager.readNote(destination);
    target.indexManager.addToIndex(destination, metadata.title || slug, content, await fs.stat(destination), metadata);
    target.indexManager.updateLinksForNote(destination, content);
    target.indexManager.updateTasksForNote(destination, content);
    await target.indexManager.saveIndexes();
    source.indexManager.removeFromIndex(fullPath);
    await source.indexManager.saveIndexes();
    if (!(await fs.readFile(fullPath)).equals(original)) throw new Error('The note changed while moving. Please retry');
    for (let index = 0; index < directories.length; index += 1) {
      if (await directorySnapshot(source.collectionRoot, directories[index][0]) !== directoryStates[index]) {
        throw new Error('Attachments or history changed while moving. Please retry');
      }
    }
    await fs.unlink(fullPath);
  } catch (error) {
    // Attempt every rollback step even if a cleanup operation fails.
    const rollbackErrors = [];
    const attempt = async action => {
      try { await action(); } catch (cleanupError) { rollbackErrors.push(cleanupError.message); }
    };
    if (createdNote) await attempt(() => fs.unlink(destination));
    for (const [, to] of [...createdDirectories].reverse()) {
      await attempt(async () => {
        await assertSafePath(target.collectionRoot, to);
        await fs.rm(to, { recursive: true, force: true });
      });
    }
    source.indexManager.hydrateState(sourceState);
    target.indexManager.hydrateState(targetState);
    await attempt(() => source.indexManager.saveIndexes());
    await attempt(() => target.indexManager.saveIndexes());
    if (rollbackErrors.length) {
      error.message += '. The source note was kept, but cleanup needs attention: ' + rollbackErrors.join('; ');
    }
    throw error;
  }
  const warnings = [];
  for (const [from] of createdDirectories) {
    try {
      await assertSafePath(source.collectionRoot, from);
      await fs.rm(from, { recursive: true, force: true });
    } catch (error) {
      warnings.push(`The note moved, but source attachments or history could not be cleaned up: ${error.message}`);
    }
  }
  return { ok: true, path: destinationRel, destinationCollection: target.collectionRoot,
    linkStats: source.indexManager.getLinkStats(), warnings };
}

module.exports = { moveNoteToCollection };
