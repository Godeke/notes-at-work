class AutosaveManager {
  constructor(fileManager, intervalMs = 2000) {
    this.fileManager = fileManager;
    this.intervalMs = intervalMs;
    this.sessions = new Map(); // noteId -> {timer,getContent,path,lastSavedHash,pending}
  }

  startAutosave(noteId, getContentFn, savePath) {
    this.stopAutosave(noteId);
    const state = { timer: null, getContent: getContentFn, path: savePath, lastSavedHash: null, pending: false };
    const tick = async () => {
      try {
        const content = await Promise.resolve(getContentFn());
        const hash = this.simpleHash(content);
        if (hash !== state.lastSavedHash) {
          state.pending = true;
          await this.fileManager.updateNote(savePath, content);
          state.lastSavedHash = hash;
          state.pending = false;
        }
      } catch (e) {
        // retry sooner on failure
        state.timer = setTimeout(tick, 1000);
        return;
      }
      state.timer = setTimeout(tick, this.intervalMs);
    };
    state.timer = setTimeout(tick, this.intervalMs);
    this.sessions.set(noteId, state);
  }

  markClean(noteId, content) {
    const sess = this.sessions.get(noteId);
    if (sess) {
      sess.lastSavedHash = this.simpleHash(content || '');
    }
  }

  stopAutosave(noteId) {
    const sess = this.sessions.get(noteId);
    if (sess) {
      clearTimeout(sess.timer);
      this.sessions.delete(noteId);
    }
  }

  simpleHash(str) {
    let h = 0, i=0, len=str.length;
    while (i < len) { h = (h << 5) - h + str.charCodeAt(i++) | 0; }
    return h;
  }
}

module.exports = AutosaveManager;
