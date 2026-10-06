const fs = require('fs').promises;
const path = require('path');
const { expandTemplate } = require('../renderer/noteTemplates');

async function ensureInbox(service) {
  const relPath = service.indexManager.titleIndex.inbox || service.toCollectionRelative(path.join(service.settings.notes_directory, 'inbox.md'));
  const { fullPath } = service.resolveCollectionNotePath(relPath);
  try {
    await service.readNote(relPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await service.fileManager.ensureDirs();
    const now = new Date().toISOString();
    try {
      await fs.writeFile(fullPath, service.fileManager.serializeNote({ title: 'Inbox', created_at: now, updated_at: now }, '# Inbox\n'),
        { encoding: 'utf8', flag: 'wx' });
    } catch (createError) {
      if (createError.code !== 'EEXIST') throw createError;
    }
  }
  return relPath;
}

async function saveCapture(service, { content, target = '' }, now = new Date()) {
  if (typeof content !== 'string' || !content.trim()) throw new Error('Enter some Markdown to capture.');
  if (content.length > 1_000_000) throw new Error('Capture is too large. Split it into smaller notes.');
  if (typeof target !== 'string') throw new Error('Choose an append destination.');
  if (target && service.isVirtualIncompleteTasksPath(target)) throw new Error('Choose an editable note.');
  const relPath = target || await ensureInbox(service);
  const note = await service.readNote(relPath);
  const separator = note.content.endsWith('\n\n') ? '' : note.content.endsWith('\n') ? '\n' : '\n\n';
  const timestamp = expandTemplate('{{date}} {{time}}', '', now);
  const result = await service.updateNote(relPath, `${note.content}${separator}## ${timestamp}\n\n${content}`, {
    expectedFreshness: note.freshness, saveReason: 'capture'
  });
  if (!result || !result.ok) throw new Error(result && result.message || 'Capture could not be saved. Your draft is still available.');
  return { path: relPath };
}

module.exports = { saveCapture };
