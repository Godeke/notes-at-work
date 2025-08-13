const path = require('path');

class LinkResolver {
  constructor(indexManager) {
    this.indexManager = indexManager; // uses titleIndex (slug->path)
  }

  // [[Note Title]] -> match by slugified form among titleIndex keys
  resolveInternalLink(linkText) {
    if (!linkText) return null;
    const normalized = linkText.trim().toLowerCase().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-');
    // Exact slug match
    for (const slug of Object.keys(this.indexManager.titleIndex)) {
      if (slug === normalized) return this.indexManager.titleIndex[slug];
    }
    return null;
  }

  // Scan contentIndex tokens referencing target path
  listBacklinks(notePath) {
    const rel = notePath.replace(/\\/g, '/').replace(/^\.[/\\]/, '');
    const backlinks = new Set();
    // We'll need a reverse map: path -> slug (build on demand)
    const pathToSlug = {};
    for (const [slug, p] of Object.entries(this.indexManager.titleIndex)) {
      pathToSlug[p] = slug;
    }
    // Rough approach: if a note's content includes the slug of target note inside tokens set
    const targetSlug = path.basename(rel, '.md');
    for (const slug of Object.keys(this.indexManager.titleIndex)) {
      const p = this.indexManager.titleIndex[slug];
      if (p === rel) continue;
      // If any token key contains the target slug as whole word segment and list includes p
      // We'll just approximate by checking if target slug token appears in contentIndex
    }
    // Better: we can't reconstruct which tokens belong to which note without scanning each token's list
    for (const [token, files] of Object.entries(this.indexManager.contentIndex)) {
      if (token.includes(targetSlug)) {
        for (const f of files) {
          if (f !== rel) backlinks.add(f);
        }
      }
    }
    return Array.from(backlinks);
  }
}

module.exports = LinkResolver;
