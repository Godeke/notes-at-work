(function (root) {
  function webPageMarkdown(html, sourceUrl, document) {
    if (typeof html !== 'string' || html.length > 2_000_000) throw new Error('Page HTML is too large to convert.');
    const template = document.createElement('template');
    template.innerHTML = html;
    const title = (template.content.querySelector('title')?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 300);
    const article = template.content.querySelector('article') || template.content.querySelector('main') || template.content;
    const escape = text => text.replace(/([\\`*_[\]<>#!])/g, '\\$1');
    const codeBlocks = [];
    const codePrefix = `CAPTURE_CODE_${crypto.randomUUID()}_`;
    const safeUrl = value => {
      try {
        const url = new URL(value, sourceUrl);
        return ['http:', 'https:', 'mailto:'].includes(url.protocol) && !url.username && !url.password
          ? url.href.replace(/\(/g, '%28').replace(/\)/g, '%29') : null;
      } catch (error) { return null; }
    };
    function convert(node) {
      if (node.nodeType === 3) return escape(node.textContent.replace(/\s+/g, ' '));
      if (node.nodeType !== 1 && node.nodeType !== 11) return '';
      const tag = node.nodeName.toLowerCase();
      if (['script', 'style', 'noscript', 'iframe', 'object', 'embed', 'form', 'nav', 'footer', 'head', 'title', 'svg', 'canvas'].includes(tag)) return '';
      if (node.hasAttribute?.('hidden') || node.getAttribute?.('aria-hidden') === 'true') return '';
      if (tag === 'pre') {
        const code = node.textContent.replace(/\n$/, '');
        const runs = code.match(/`+/g) || [];
        const fence = '`'.repeat(Math.max(3, ...runs.map(run => run.length + 1)));
        const marker = `${codePrefix}${codeBlocks.length}`;
        codeBlocks.push(`${fence}\n${code}\n${fence}`);
        return `\n\n${marker}\n\n`;
      }
      if (tag === 'table') {
        const rows = Array.from(node.querySelectorAll('tr')).map(row => Array.from(row.children)
          .filter(cell => ['td', 'th'].includes(cell.nodeName.toLowerCase()))
          .map(cell => Array.from(cell.childNodes).map(convert).join('').trim().replace(/\s+/g, ' ').replace(/\|/g, '\\|')));
        if (!rows.length) return '';
        const width = Math.max(...rows.map(row => row.length));
        const line = row => `| ${Array.from({ length: width }, (_, index) => row[index] || '').join(' | ')} |`;
        return `\n\n${line(rows[0])}\n${line(Array(width).fill('---'))}\n${rows.slice(1).map(line).join('\n')}\n\n`;
      }
      const children = Array.from(node.childNodes).map(convert).join('');
      if (/^h[1-6]$/.test(tag)) return `\n\n${'#'.repeat(Number(tag[1]))} ${children.trim()}\n\n`;
      if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main') return `\n\n${children.trim()}\n\n`;
      if (tag === 'br') return '  \n';
      if (tag === 'hr') return '\n\n---\n\n';
      if (['strong', 'b'].includes(tag)) return `**${children.trim()}**`;
      if (['em', 'i'].includes(tag)) return `*${children.trim()}*`;
      if (tag === 'code') {
        const text = node.textContent;
        const fence = '`'.repeat(Math.max(1, ...(text.match(/`+/g) || []).map(run => run.length + 1)));
        return `${fence} ${text} ${fence}`;
      }
      if (tag === 'a') {
        const url = safeUrl(node.getAttribute('href') || '');
        return url ? `[${children.trim()}](${url})` : children;
      }
      if (tag === 'img') {
        const url = safeUrl(node.getAttribute('src') || '');
        const alt = escape(node.getAttribute('alt') || 'Image');
        return url ? `![${alt}](${url})` : alt;
      }
      if (tag === 'li') {
        const parent = node.parentElement;
        const ordered = parent?.nodeName.toLowerCase() === 'ol';
        const start = Number(parent?.getAttribute('start')) || 1;
        const number = Number(node.getAttribute('value')) || (start + Array.from(parent?.children || []).indexOf(node));
        return `\n${ordered ? `${number}.` : '-'} ${children.trim().replace(/\n/g, '\n  ')}\n`;
      }
      if (tag === 'ul' || tag === 'ol') return `\n${children}\n`;
      if (tag === 'blockquote') return `\n\n${children.trim().split('\n').map(line => `> ${line}`).join('\n')}\n\n`;
      return children;
    }
    let content = convert(article).replace(/\n[ \t]+\n/g, '\n\n').replace(/\n{3,}/g, '\n\n').trim();
    codeBlocks.forEach((block, index) => { content = content.replace(`${codePrefix}${index}`, () => block); });
    if (!content) throw new Error('No readable page content was found. Paste an excerpt instead.');
    return { title: title || new URL(sourceUrl).hostname, content };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = webPageMarkdown;
  else root.webPageMarkdown = webPageMarkdown;
})(typeof window !== 'undefined' ? window : globalThis);
