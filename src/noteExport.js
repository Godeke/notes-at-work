const fs = require('fs').promises;
const path = require('path');
const MarkdownIt = require('markdown-it');
const { assessMarkdownRender } = require('../renderer/renderSecurity');

const imageTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_EMBEDDED_BYTES = 25 * 1024 * 1024;

async function buildNoteExport({ content, title, collectionRoot, notePath }) {
  if (typeof content !== 'string') throw new Error('Note content must be text');
  const parser = new MarkdownIt({ html: false, linkify: true, typographer: true });
  const assessment = assessMarkdownRender(content, source => parser.parse(source, {}));
  if (!assessment.allowed) throw new Error(assessment.reasons.join('. '));
  const escape = parser.utils.escapeHtml;
  const warnings = new Set();
  const root = await fs.realpath(collectionRoot);
  const { tokens } = assessment;
  let embeddedBytes = 0;
  const images = new Map();
  const headings = new Map();

  async function embedImage(source) {
    if (images.has(source)) return images.get(source);
    if (/^[a-z][a-z\d+.-]*:/i.test(source) || source.startsWith('//') || path.isAbsolute(source)) {
      warnings.add('Remote and absolute-path images are represented by their alternative text.');
      return null;
    }
    try {
      const decoded = decodeURIComponent(source.split(/[?#]/)[0]);
      const candidate = path.resolve(root, decoded.startsWith('data/') ? decoded : path.join(path.dirname(notePath), decoded));
      const relative = path.relative(root, candidate);
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('Image is outside the collection');
      const real = await fs.realpath(candidate);
      const realRelative = path.relative(root, real);
      if (realRelative === '..' || realRelative.startsWith(`..${path.sep}`) || path.isAbsolute(realRelative)) throw new Error('Image is outside the collection');
      const type = imageTypes[path.extname(real).toLowerCase()];
      if (!type) throw new Error('Unsupported image type');
      const stat = await fs.stat(real);
      if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES || embeddedBytes + stat.size > MAX_EMBEDDED_BYTES) throw new Error('Image exceeds export limits');
      const bytes = await fs.readFile(real);
      if (bytes.length > MAX_IMAGE_BYTES || embeddedBytes + bytes.length > MAX_EMBEDDED_BYTES) throw new Error('Image exceeds export limits');
      embeddedBytes += bytes.length;
      const data = `data:${type};base64,${bytes.toString('base64')}`;
      images.set(source, data);
      return data;
    } catch (error) {
      warnings.add(`Image could not be embedded: ${source}`);
      images.set(source, null);
      return null;
    }
  }

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type === 'heading_open') {
      const label = tokens[index + 1]?.content || 'section';
      const slug = label.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-') || 'section';
      const count = headings.get(slug) || 0;
      headings.set(slug, count + 1);
      token.attrSet('id', count ? `${slug}-${count + 1}` : slug);
    }
    for (const child of token.children || []) {
      if (child.type === 'image') {
        const source = child.attrGet('src') || '';
        const data = await embedImage(source);
        if (data) child.attrSet('src', data);
        else {
          child.type = 'text';
          child.content = `[Image: ${child.content || 'no alternative text'}]`;
        }
      }
      if (child.type === 'link_open') {
        const href = child.attrGet('href') || '';
        if (!/^(https?:|mailto:|#)/i.test(href)) {
          child.attrSet('data-note-reference', href);
          child.attrSet('title', `Collection reference: ${href}`);
          child.attrs = child.attrs.filter(([name]) => name !== 'href');
          warnings.add('Collection links are labeled references; linked notes and non-image attachments are not included.');
        }
      }
    }
  }
  const originalText = parser.renderer.rules.text;
  parser.renderer.rules.text = (items, index, options, env, renderer) => {
    const value = originalText ? originalText(items, index, options, env, renderer) : escape(items[index].content);
    return value.replace(/\[\[([^\]\n]+)\]\]/g, (match, reference) => {
      warnings.add('Collection links are labeled references; linked notes and non-image attachments are not included.');
      return `<span class="note-reference">${reference} <small>(note reference)</small></span>`;
    });
  };
  const body = parser.renderer.render(tokens, parser.options, {});
  const warningList = [...warnings];
  const footer = warningList.length ? `<aside aria-label="Export details"><h2>Export details</h2><ul>${warningList.map(warning => `<li>${escape(warning)}</li>`).join('')}</ul></aside>` : '';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escape(String(title || 'Note'))}</title><style>
body{max-width:900px;margin:40px auto;padding:0 24px;color:#17202a;font:16px/1.6 system-ui,sans-serif}img{max-width:100%;height:auto}pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:16px;background:#f4f5f7}code{font-family:monospace}table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #ccc;padding:6px 10px}blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:18px}a{color:#165a9b}a[data-note-reference]::after{content:' (collection reference)';font-size:0.8em}aside{border-top:1px solid #ccc;margin-top:32px;font-size:0.85em;color:#555}h1,h2,h3,h4,h5,h6{line-height:1.25;break-after:avoid}p{orphans:3;widows:3}pre,blockquote,tr{break-inside:avoid}@page{margin:18mm}@media print{body{margin:0;max-width:none;padding:0}a{color:inherit}}
</style></head><body><header><h1>${escape(String(title || 'Note'))}</h1></header><main>${body}</main>${footer}</body></html>`;
  return { html, warnings: warningList };
}

module.exports = { buildNoteExport };
