(function initPreviewScrollSync(globalScope) {
  function buildPreviewLineAnchors(rootEl) {
    if (!rootEl || typeof rootEl.querySelectorAll !== 'function') {
      return [];
    }

    const anchors = Array.from(rootEl.querySelectorAll('[data-source-line]'))
      .map((el) => {
        const startLine = Number.parseInt(el.getAttribute('data-source-line') || '', 10);
        const rawEndLine = Number.parseInt(el.getAttribute('data-source-line-end') || '', 10);
        if (!Number.isFinite(startLine)) return null;
        const endLine = Number.isFinite(rawEndLine) ? Math.max(rawEndLine, startLine) : startLine;
        return {
          startLine,
          endLine,
          span: Math.max(endLine - startLine, 0) + 1,
          el
        };
      })
      .filter(Boolean);

    anchors.sort((a, b) => {
      if (a.startLine !== b.startLine) return a.startLine - b.startLine;
      return a.span - b.span;
    });

    return anchors;
  }

  function getTopVisiblePreviewSourceLine(rootEl, anchors = []) {
    if (!rootEl || !anchors.length) return null;

    const rootRect = rootEl.getBoundingClientRect();
    const viewportTop = rootRect.top;
    let containingAnchor = null;
    let nextAnchor = null;
    let nextDistance = Infinity;

    for (const anchor of anchors) {
      const rect = anchor.el.getBoundingClientRect();
      if (rect.bottom < viewportTop) {
        continue;
      }

      if (rect.top <= viewportTop) {
        if (!containingAnchor || anchor.span < containingAnchor.span) {
          containingAnchor = anchor;
        }
        continue;
      }

      const distance = rect.top - viewportTop;
      if (distance < nextDistance || (distance === nextDistance && nextAnchor && anchor.span < nextAnchor.span)) {
        nextDistance = distance;
        nextAnchor = anchor;
      }
    }

    const anchor = containingAnchor || nextAnchor;
    if (!anchor) return null;

    const rect = anchor.el.getBoundingClientRect();
    if (anchor.span > 1 && rect.height > 1 && rect.top <= viewportTop && rect.bottom >= viewportTop) {
      const progress = Math.min(Math.max((viewportTop - rect.top) / rect.height, 0), 1);
      const sourceOffset = Math.floor(progress * (anchor.span - 1));
      return Math.min(anchor.startLine + sourceOffset, anchor.endLine);
    }

    return anchor.startLine;
  }

  function findPreviewAnchorForLine(anchors = [], sourceLine) {
    if (!anchors.length || !Number.isFinite(sourceLine)) return null;

    let containingAnchor = null;
    let precedingAnchor = null;

    for (const anchor of anchors) {
      if (anchor.startLine <= sourceLine && anchor.endLine >= sourceLine) {
        if (!containingAnchor || anchor.span < containingAnchor.span) {
          containingAnchor = anchor;
        }
        continue;
      }

      if (anchor.startLine <= sourceLine) {
        if (
          !precedingAnchor ||
          anchor.startLine > precedingAnchor.startLine ||
          (anchor.startLine === precedingAnchor.startLine && anchor.span < precedingAnchor.span)
        ) {
          precedingAnchor = anchor;
        }
      }
    }

    return containingAnchor || precedingAnchor || anchors[0];
  }

  const api = {
    buildPreviewLineAnchors,
    getTopVisiblePreviewSourceLine,
    findPreviewAnchorForLine
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  globalScope.previewScrollSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
