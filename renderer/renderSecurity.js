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

  function assessMarkdownRender(markdown, limits = DEFAULT_RENDER_LIMITS) {
    const source = String(markdown || '');
    const fencedBlocks = Array.from(source.matchAll(/^```([^\n]*)\n([\s\S]*?)^```\s*$/gm));
    const mermaidBlocks = fencedBlocks.filter(match => match[1].trim().toLowerCase() === 'mermaid');
    const codeChars = fencedBlocks.reduce((sum, match) => sum + match[2].length, 0);
    const largestMermaid = mermaidBlocks.reduce((max, match) => Math.max(max, match[2].length), 0);
    const reasons = [];
    if (source.length > limits.markdownChars) reasons.push('Markdown is too large to preview safely');
    if (fencedBlocks.length > limits.codeBlocks) reasons.push('Too many fenced code blocks');
    if (codeChars > limits.codeChars) reasons.push('Fenced code content is too large');
    if (mermaidBlocks.length > limits.mermaidDiagrams) reasons.push('Too many Mermaid diagrams');
    if (largestMermaid > limits.mermaidSourceChars) reasons.push('A Mermaid diagram is too large');
    return {
      allowed: reasons.length === 0,
      reasons,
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

  return { DEFAULT_RENDER_LIMITS, assessMarkdownRender, createLatestRenderScheduler, withTimeout };
});
