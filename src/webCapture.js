function validateWebUrl(url) {
  if (typeof url !== 'string' || url.length > 8192) throw new Error('Enter the source web URL.');
  let source;
  try { source = new URL(url); } catch (error) { throw new Error('Enter a valid HTTP or HTTPS source URL.'); }
  if (!['http:', 'https:'].includes(source.protocol) || source.username || source.password) throw new Error('Use an HTTP or HTTPS URL without embedded credentials.');
  return source;
}

function buildWebCapture({ title, url, content }, now = new Date()) {
  if (typeof title !== 'string' || !title.trim() || title.length > 300 || /[\r\n]/.test(title)) throw new Error('Enter a source title on one line (up to 300 characters).');
  const source = validateWebUrl(url);
  if (typeof content !== 'string' || !content.trim()) throw new Error('Enter the excerpt to capture.');
  if (content.length > 1_000_000) throw new Error('The excerpt is too large. Split it into smaller notes.');
  const heading = title.trim().replace(/([\\`*_[\]<>#])/g, '\\$1');
  const safeUrl = source.href.replace(/</g, '%3C').replace(/>/g, '%3E');
  return { title: title.trim(), content: `# ${heading}\n\nSource: <${safeUrl}>\nCaptured: ${now.toISOString()}\n\n---\n\n${content}` };
}

async function fetchWebPage(url, fetchPage = fetch) {
  let source = validateWebUrl(url);
  const signal = AbortSignal.timeout(20000);
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    const response = await fetchPage(source.href, { redirect: 'manual', credentials: 'omit', signal, headers: { Accept: 'text/html' } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (!location) throw new Error('Page redirect has no destination.');
      source = validateWebUrl(new URL(location, source).href);
      continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Page request failed (${response.status}). Paste an excerpt instead.`); }
    if (!(response.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
      await response.body?.cancel();
      throw new Error('The URL did not return an HTML page. Paste an excerpt instead.');
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('The page returned no content.');
    const parts = [];
    let total = 0;
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        total += result.value.length;
        if (total > 2_000_000) throw new Error('Page is too large to capture. Paste a selected excerpt instead.');
        parts.push(Buffer.from(result.value));
      }
    } catch (error) { await reader.cancel().catch(() => {}); throw error; }
    const charset = /charset\s*=\s*["']?([^;\s"']+)/i.exec(response.headers.get('content-type'))?.[1] || 'utf-8';
    return { url: source.href, html: new TextDecoder(charset).decode(Buffer.concat(parts)) };
  }
  throw new Error('Too many page redirects. Paste an excerpt instead.');
}

module.exports = { buildWebCapture, fetchWebPage };
