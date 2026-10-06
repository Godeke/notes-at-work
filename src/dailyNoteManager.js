const fs = require('fs').promises;
const path = require('path');
const { expandTemplate } = require('../renderer/noteTemplates');

const pending = new WeakMap();

function openDailyNote(service, now = new Date()) {
  const date = expandTemplate('{{date}}', '', now);
  let dates = pending.get(service);
  if (!dates) {
    dates = new Map();
    pending.set(service, dates);
  }
  if (dates.has(date)) return dates.get(date);
  const work = ensureDailyNote(service, now).finally(() => dates.delete(date));
  dates.set(date, work);
  return work;
}

async function indexDailyNote(service, fullPath, relPath, date) {
  const note = await service.readNote(relPath);
  const stat = await service.getFileStat(fullPath);
  service.indexManager.addToIndex(fullPath, note.metadata.title || date, note.content, stat, note.metadata);
  service.indexManager.updateLinksForNote(fullPath, note.content);
  service.indexManager.updateTasksForNote(fullPath, note.content);
  await service.indexManager.saveIndexes();
  service.enqueueSearchEnrichmentForNote(fullPath, note.metadata.title || date, note.content, note.metadata, 'create');
}

async function ensureDailyNote(service, now) {
  const date = expandTemplate('{{date}}', '', now);
  const slug = date;
  const indexedPath = service.indexManager.titleIndex[slug];
  const defaultPath = service.toCollectionRelative(path.join(service.settings.notes_directory, `${slug}.md`));
  const relPath = indexedPath || defaultPath;
  const { fullPath } = service.resolveCollectionNotePath(relPath);
  try {
    await service.readNote(relPath);
    if (!indexedPath) await indexDailyNote(service, fullPath, relPath, date);
    return { path: relPath, created: false };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const response = await service.listNotes();
  const templates = response.notes.filter(note => note.title === 'Template: Daily Note');
  if (templates.length > 1) throw new Error('More than one Template: Daily Note exists. Rename the extra templates before creating a daily note.');
  const template = templates.length ? await service.readNote(templates[0].path) : null;
  const content = template ? expandTemplate(template.content, date, now) : `# ${date}\n`;
  const iso = now.toISOString();
  await service.fileManager.ensureDirs();
  let created = true;
  try {
    await fs.writeFile(fullPath, service.fileManager.serializeNote({
      title: date, created_at: iso, updated_at: iso
    }, content), { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    created = false;
  }
  // Index the actual disk content, including an externally created winner.
  await indexDailyNote(service, fullPath, relPath, date);
  return { path: relPath, created };
}

module.exports = { openDailyNote };
