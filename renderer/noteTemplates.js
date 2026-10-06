(function (root) {
  const PREFIX = 'Template:';

  function templateName(title) {
    const value = String(title || '');
    return value.startsWith(PREFIX) ? value.slice(PREFIX.length).trim() : null;
  }

  function expandTemplate(content, title, now = new Date()) {
    const pad = value => String(value).padStart(2, '0');
    const variables = {
      title: String(title || ''),
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}`
    };
    return String(content || '').replace(/\{\{\s*(title|date|time)\s*\}\}/g,
      (match, name) => variables[name]);
  }

  const api = { templateName, expandTemplate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NoteTemplates = api;
})(typeof window !== 'undefined' ? window : globalThis);
