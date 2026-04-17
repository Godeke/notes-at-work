(function initLinkSuggestPosition(globalScope) {
  function toFiniteNumber(value, fallback) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  }

  function resolveLinkSuggestPlacement(caret, popupRect, viewport, options = {}) {
    const margin = Math.max(0, toFiniteNumber(options.margin, 8));
    const gap = Math.max(0, toFiniteNumber(options.gap, 2));
    const viewportWidth = Math.max(0, toFiniteNumber(viewport && viewport.width, 0));
    const viewportHeight = Math.max(0, toFiniteNumber(viewport && viewport.height, 0));
    const popupWidth = Math.max(0, toFiniteNumber(popupRect && popupRect.width, 0));
    const popupHeight = Math.max(0, toFiniteNumber(popupRect && popupRect.height, 0));
    const caretTop = toFiniteNumber(caret && caret.top, toFiniteNumber(caret && caret.bottom, margin));
    const caretBottom = toFiniteNumber(caret && caret.bottom, caretTop);
    const caretLeft = toFiniteNumber(caret && caret.left, margin);
    const defaultMaxHeight = Math.max(0, toFiniteNumber(options.defaultMaxHeight, popupHeight));

    const availableBelow = Math.max(0, viewportHeight - margin - caretBottom - gap);
    const availableAbove = Math.max(0, caretTop - margin - gap);
    const fitsBelow = popupHeight <= availableBelow;
    const fitsAbove = popupHeight <= availableAbove;

    let placement = 'below';
    if (!fitsBelow && (fitsAbove || availableAbove > availableBelow)) {
      placement = 'above';
    }

    const availableHeight = placement === 'above' ? availableAbove : availableBelow;
    const maxHeight = Math.max(0, Math.min(defaultMaxHeight, availableHeight));
    const effectiveHeight = Math.min(popupHeight, maxHeight || popupHeight);
    const maxLeft = Math.max(margin, viewportWidth - margin - popupWidth);
    let top = placement === 'above'
      ? caretTop - gap - effectiveHeight
      : caretBottom + gap;
    let left = Math.min(Math.max(caretLeft, margin), maxLeft);
    const maxTop = Math.max(margin, viewportHeight - margin - effectiveHeight);

    top = Math.min(Math.max(top, margin), maxTop);
    left = Math.min(Math.max(left, margin), maxLeft);

    return {
      placement,
      top,
      left,
      maxHeight
    };
  }

  const api = {
    resolveLinkSuggestPlacement
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  globalScope.linkSuggestPosition = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
