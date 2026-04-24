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

  function getVisiblePreviewSourceLine(rootEl, anchors = [], edge = 'top') {
    if (!rootEl || !anchors.length) return null;

    const rootRect = rootEl.getBoundingClientRect();
    const viewportEdge = edge === 'bottom' ? rootRect.bottom : rootRect.top;
    let containingAnchor = null;
    let fallbackAnchor = null;
    let fallbackDistance = Infinity;

    for (const anchor of anchors) {
      const rect = anchor.el.getBoundingClientRect();
      if (edge === 'bottom') {
        if (rect.top <= viewportEdge && rect.bottom >= viewportEdge) {
          if (!containingAnchor || anchor.span < containingAnchor.span) {
            containingAnchor = anchor;
          }
          continue;
        }

        if (rect.bottom <= viewportEdge) {
          const distance = viewportEdge - rect.bottom;
          if (
            distance < fallbackDistance ||
            (distance === fallbackDistance && fallbackAnchor && anchor.span < fallbackAnchor.span)
          ) {
            fallbackDistance = distance;
            fallbackAnchor = anchor;
          }
        }
        continue;
      }

      if (rect.bottom < viewportEdge) {
        continue;
      }

      if (rect.top <= viewportEdge) {
        if (!containingAnchor || anchor.span < containingAnchor.span) {
          containingAnchor = anchor;
        }
        continue;
      }

      const distance = rect.top - viewportEdge;
      if (
        distance < fallbackDistance ||
        (distance === fallbackDistance && fallbackAnchor && anchor.span < fallbackAnchor.span)
      ) {
        fallbackDistance = distance;
        fallbackAnchor = anchor;
      }
    }

    const anchor = containingAnchor || fallbackAnchor;
    if (!anchor) return null;

    const rect = anchor.el.getBoundingClientRect();
    if (anchor.span > 1 && rect.height > 1 && rect.top <= viewportEdge && rect.bottom >= viewportEdge) {
      const progress = Math.min(Math.max((viewportEdge - rect.top) / rect.height, 0), 1);
      const sourceOffset = Math.floor(progress * (anchor.span - 1));
      return Math.min(anchor.startLine + sourceOffset, anchor.endLine);
    }

    return anchor.startLine;
  }

  function getTopVisiblePreviewSourceLine(rootEl, anchors = []) {
    return getVisiblePreviewSourceLine(rootEl, anchors, 'top');
  }

  function getBottomVisiblePreviewSourceLine(rootEl, anchors = []) {
    return getVisiblePreviewSourceLine(rootEl, anchors, 'bottom');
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

  function findPreviewHighlightAnchorsForLine(anchors = [], sourceLine) {
    if (!anchors.length || !Number.isFinite(sourceLine)) return [];

    const containingAnchors = anchors.filter((anchor) =>
      anchor.startLine <= sourceLine && anchor.endLine >= sourceLine
    );
    if (!containingAnchors.length) return [];

    let tightestSpan = Infinity;
    for (const anchor of containingAnchors) {
      if (anchor.span < tightestSpan) {
        tightestSpan = anchor.span;
      }
    }

    return containingAnchors.filter((anchor) => anchor.span === tightestSpan);
  }

  function isPreviewSourceLineVisible(rootEl, anchors = [], sourceLine, options = {}) {
    if (!rootEl || !anchors.length || !Number.isFinite(sourceLine)) return false;

    const matchingAnchors = findPreviewHighlightAnchorsForLine(anchors, sourceLine);
    if (!matchingAnchors.length) return false;

    const rootRect = rootEl.getBoundingClientRect();
    const requestedMargin = Number(options.margin);
    const margin = Number.isFinite(requestedMargin) ? Math.max(requestedMargin, 0) : 0;
    const minVisibleTop = rootRect.top + margin;
    const maxVisibleBottom = rootRect.bottom - margin;

    return matchingAnchors.some((anchor) => {
      const rect = anchor.el.getBoundingClientRect();
      return rect.bottom >= minVisibleTop && rect.top <= maxVisibleBottom;
    });
  }

  const api = {
    buildPreviewLineAnchors,
    getBottomVisiblePreviewSourceLine,
    getTopVisiblePreviewSourceLine,
    findPreviewAnchorForLine,
    findPreviewHighlightAnchorsForLine,
    isPreviewSourceLineVisible
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  globalScope.previewScrollSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
