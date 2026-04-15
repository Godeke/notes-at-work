(function initFindInNote(globalScope) {
  function collectFindMatches(text, query, options = {}) {
    const source = String(text || '');
    const term = String(query || '').trim();

    if (!term) return [];

    const caseSensitive = options.caseSensitive === true;
    const haystack = caseSensitive ? source : source.toLocaleLowerCase();
    const needle = caseSensitive ? term : term.toLocaleLowerCase();
    const matches = [];
    let searchFrom = 0;

    while (searchFrom <= haystack.length - needle.length) {
      const matchIndex = haystack.indexOf(needle, searchFrom);
      if (matchIndex === -1) break;

      matches.push({
        start: matchIndex,
        end: matchIndex + needle.length
      });

      searchFrom = matchIndex + Math.max(needle.length, 1);
    }

    return matches;
  }

  function resolveActiveFindIndex(matches, selectionStart, options = {}) {
    if (!Array.isArray(matches) || !matches.length) {
      return -1;
    }

    if (options.preserveIndex === true) {
      const previousIndex = Number(options.previousIndex);
      if (Number.isInteger(previousIndex)) {
        return Math.max(0, Math.min(previousIndex, matches.length - 1));
      }
    }

    const caret = Number(selectionStart) || 0;
    const firstIndexAtOrAfterSelection = matches.findIndex((item) => item.start >= caret);
    return firstIndexAtOrAfterSelection >= 0 ? firstIndexAtOrAfterSelection : 0;
  }

  function resolveFindStepFocusElement(direction, controls = {}) {
    if (direction < 0) {
      return controls.findPrevBtn || controls.findNextBtn || null;
    }
    return controls.findNextBtn || controls.findPrevBtn || null;
  }

  const api = {
    collectFindMatches,
    resolveActiveFindIndex,
    resolveFindStepFocusElement
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  globalScope.findInNote = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
