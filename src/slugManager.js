const path = require('path');
const fs = require('fs').promises;

class SlugManager {
  constructor(notesDir) {
    this.notesDir = notesDir || path.join(process.cwd(), 'data', 'notes');
  }

  slugify(title) {
    return title
      .toString()
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');
  }

  async ensureUniqueSlug(slug) {
    await fs.mkdir(this.notesDir, { recursive: true });
    let candidate = slug;
    let i = 1;
    while (true) {
      const p = path.join(this.notesDir, `${candidate}.md`);
      try {
        await fs.access(p);
        candidate = `${slug}-${i++}`;
      } catch (e) {
        return candidate;
      }
    }
  }
}

module.exports = SlugManager;
