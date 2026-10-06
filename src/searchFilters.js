const FILTER_NAMES = new Set(['title', 'tag', 'task', 'created', 'updated',
  'created-after', 'created-before', 'updated-after', 'updated-before']);

function parseSearchFilters(query) {
  const source = String(query || '').trim();
  const filters = [];
  const text = [];
  let offset = 0;
  while (offset < source.length) {
    while (/\s/.test(source[offset] || '') && offset < source.length) offset += 1;
    if (offset >= source.length) break;
    const start = offset;
    const prefix = source.slice(offset).match(/^([a-z-]+):/i);
    const name = prefix && prefix[1].toLowerCase();
    const recognized = FILTER_NAMES.has(name);
    if (recognized) offset += prefix[0].length;
    let value = '';
    if (source[offset] === '"') {
      offset += 1;
      let closed = false;
      while (offset < source.length) {
        const char = source[offset++];
        if (char === '"') { closed = true; break; }
        if (char === '\\' && ['"', '\\'].includes(source[offset])) value += source[offset++];
        else value += char;
      }
      if (recognized && !closed) throw new Error(`Close the quoted value for ${name}:`);
    } else {
      while (offset < source.length && !/\s/.test(source[offset])) value += source[offset++];
    }
    if (!recognized) {
      text.push(source.slice(start, offset));
      continue;
    }
    if (!value.trim()) throw new Error(`Provide a value for ${name}:`);
    if (offset < source.length && !/\s/.test(source[offset])) throw new Error(`Add a space after ${name}:`);
    if (name === 'task' && !['incomplete', 'complete', 'any', 'none'].includes(value.toLowerCase())) {
      throw new Error('Use task:incomplete, task:complete, task:any, or task:none');
    }
    if (/^(created|updated)/.test(name)) {
      const parsed = new Date(`${value}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        throw new Error(`Use a valid YYYY-MM-DD date for ${name}:`);
      }
    }
    filters.push({ name, value });
  }
  return { text: filters.length ? text.join(' ') : source, filters };
}

function localDate(value) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function matchesSearchFilters(document, filters) {
  return filters.every(({ name, value }) => {
    const lower = value.toLowerCase();
    if (name === 'title') return String(document.title || '').toLowerCase().includes(lower);
    if (name === 'tag') return (document.tags || []).some(tag => String(tag).replace(/^#/, '').toLowerCase() === lower.replace(/^#/, ''));
    if (name === 'task') {
      const tasks = document.taskEntries || [];
      if (lower === 'any') return tasks.length > 0;
      if (lower === 'none') return tasks.length === 0;
      return tasks.some(task => lower === 'complete' ? task.checked === true : task.checked === false);
    }
    const [field, comparison] = name.split('-');
    const date = localDate(field === 'created' ? document.createdAt : document.updatedAt);
    if (!date) return false;
    if (comparison === 'after') return date >= value;
    if (comparison === 'before') return date <= value;
    return date === value;
  });
}

module.exports = { parseSearchFilters, matchesSearchFilters, localDate };
