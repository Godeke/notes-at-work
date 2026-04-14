(function initTrackedRevision(globalScope) {
  function createTrackedRevision(initialRevision = 0) {
    let currentRevision = initialRevision;

    return {
      get current() {
        return currentRevision;
      },
      bump() {
        currentRevision += 1;
        return currentRevision;
      },
      isCurrent(revision) {
        return revision === currentRevision;
      }
    };
  }

  const api = { createTrackedRevision };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  globalScope.trackedRevision = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
