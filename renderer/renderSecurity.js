(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.renderSecurity = api;
})(typeof window !== 'undefined' ? window : globalThis, function() {
  const DEFAULT_RENDER_LIMITS = Object.freeze({
    markdownChars: 1_000_000,
    codeBlocks: 200,
    codeChars: 500_000,
    mermaidDiagrams: 25,
    mermaidSourceChars: 100_000
  });

  // Encode raw filesystem names once, including literal percent signs and Markdown delimiters.
  function encodeImagePath(relativePath) {
    return relativePath.split('/').map(segment =>
      encodeURIComponent(segment).replace(/\(/g, '%28').replace(/\)/g, '%29')
    ).join('/');
  }

  // Counts the blocks the Markdown parser finds, so every way of writing a
  // fence (``` or ~~~, indented, in a quote or list) falls under the limits.
  function assessMarkdownRender(markdown, parse, limits = DEFAULT_RENDER_LIMITS) {
    const source = String(markdown || '');
    const reasons = [];
    const tooLarge = source.length > limits.markdownChars;
    if (tooLarge) reasons.push('Markdown is too large to preview safely');
    const tokens = tooLarge ? [] : parse(source);
    const fencedBlocks = tokens.filter(token => token.type === 'fence');
    const mermaidBlocks = fencedBlocks.filter(token => /^mermaid(\s|$)/i.test(token.info.trim()));
    const codeChars = fencedBlocks.reduce((sum, token) => sum + token.content.length, 0);
    const largestMermaid = mermaidBlocks.reduce((max, token) => Math.max(max, token.content.length), 0);
    if (fencedBlocks.length > limits.codeBlocks) reasons.push('Too many fenced code blocks');
    if (codeChars > limits.codeChars) reasons.push('Fenced code content is too large');
    if (mermaidBlocks.length > limits.mermaidDiagrams) reasons.push('Too many Mermaid diagrams');
    if (largestMermaid > limits.mermaidSourceChars) reasons.push('A Mermaid diagram is too large');
    return {
      allowed: reasons.length === 0,
      reasons,
      tokens,
      markdownChars: source.length,
      codeBlockCount: fencedBlocks.length,
      codeChars,
      mermaidDiagramCount: mermaidBlocks.length,
      largestMermaid
    };
  }

  function createLatestRenderScheduler({ requestFrame, cancelFrame }) {
    let pendingFrame = null;
    return {
      schedule(callback) {
        if (pendingFrame !== null) cancelFrame(pendingFrame);
        pendingFrame = requestFrame(() => {
          pendingFrame = null;
          callback();
        });
      },
      cancel() {
        if (pendingFrame === null) return;
        cancelFrame(pendingFrame);
        pendingFrame = null;
      }
    };
  }

  function withTimeout(promise, timeoutMs, message = 'Operation timed out') {
    let timer;
    const timeout = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    });
    return Promise.race([Promise.resolve(promise), timeout])
      .finally(() => clearTimeout(timer));
  }

  return { encodeImagePath, DEFAULT_RENDER_LIMITS, assessMarkdownRender, createLatestRenderScheduler, withTimeout };
});
