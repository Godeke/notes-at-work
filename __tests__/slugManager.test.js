const SlugManager = require('../src/slugManager');
const path = require('path');
const fs = require('fs').promises;

describe('SlugManager', () => {
  const tmp = path.join(process.cwd(), 'tmp-notes');
  let s;
  beforeAll(async () => {
    await fs.mkdir(tmp, { recursive: true });
    s = new SlugManager(tmp);
  });
  afterAll(async () => {
    // cleanup
    try { await fs.rm(tmp, { recursive: true, force: true }); } catch(e){}
  });
  test('slugify basic', () => {
    expect(s.slugify('Meeting Notes 2025-01-10')).toBe('meeting-notes-2025-01-10');
    expect(s.slugify('  Hello, World!! ')).toBe('hello-world');
  });
  test('ensureUniqueSlug creates unique', async () => {
    const slug = 'test-slug';
    const file = path.join(tmp, `${slug}.md`);
    await fs.writeFile(file, 'hi');
    const unique = await s.ensureUniqueSlug(slug);
    expect(unique).not.toBe(slug);
    expect(unique.startsWith(slug)).toBe(true);
  });
});
