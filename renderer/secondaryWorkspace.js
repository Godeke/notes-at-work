import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';

export function createSecondaryWorkspace({ getCollection, getPrimaryPath, positions, report }) {
  const pane = document.getElementById('secondaryPane');
  const picker = document.getElementById('secondaryNote');
  const status = document.getElementById('secondaryStatus');
  let view = null;
  let path = null;
  let collection = null;
  let freshness = null;
  let dirty = false;
  let timer = null;
  let pending = null;
  let revision = 0;
  const sessionKey = 'notesAtWork.secondaryWorkspace.v1';

  function remember() {
    if (!view || !path) return;
    const selection = view.state.selection.main;
    try { positions.save(collection, path, { start: selection.from, end: selection.to,
      scrollTop: view.scrollDOM.scrollTop, scrollLeft: view.scrollDOM.scrollLeft }); }
    catch (error) { report(error.message); }
  }

  function saveSession(value) {
    try {
      const sessions = JSON.parse(localStorage.getItem(sessionKey) || '{}');
      if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)) throw new Error('Invalid workspace settings');
      sessions[getCollection()] = value;
      localStorage.setItem(sessionKey, JSON.stringify(sessions));
    } catch (error) { report(error.message); }
  }

  async function flush() {
    clearTimeout(timer);
    if (pending) { if (!(await pending).ok) return { ok: false }; }
    if (!dirty || !view) { remember(); return { ok: true }; }
    if (collection !== getCollection()) return { ok: false };
    const content = view.state.doc.toString();
    status.textContent = 'Saving…';
    pending = (async () => {
      try {
        const result = await window.api.saveNote(path, content, { expectedFreshness: freshness, saveReason: 'autosave' });
        if (!result || result.ok !== true) throw new Error(result?.conflict ? 'Save conflict. Your edits are retained.' : 'Save failed. Your edits are retained.');
        freshness = result.freshness;
        dirty = view.state.doc.toString() !== content;
        status.textContent = dirty ? 'Unsaved edits' : 'Saved';
        remember();
        return { ok: true };
      } catch (error) { status.textContent = error.message; return { ok: false }; }
    })();
    const outcome = await pending;
    pending = null;
    if (outcome.ok && dirty) return flush();
    return outcome;
  }

  async function open(nextPath, { discard = false, focus = true } = {}) {
    if (pending) await pending;
    clearTimeout(timer);
    if (!nextPath || nextPath === getPrimaryPath()) {
      status.textContent = 'Choose a different note from the primary editor.';
      picker.value = path || '';
      return false;
    }
    if (!discard && !(await flush()).ok) { picker.value = path || ''; return false; }
    remember();
    const request = ++revision;
    const nextCollection = getCollection();
    const priorView = view;
    const priorContent = view?.state.doc.toString();
    try {
      const note = await window.api.readNote(nextPath);
      if (request !== revision || nextCollection !== getCollection()) return false;
      if (priorView === view && view && view.state.doc.toString() !== priorContent) {
        status.textContent = 'Edits changed while opening a note. Save and choose the destination again.';
        picker.value = path || '';
        return false;
      }
      if (note.virtual && note.virtual.editable === false) throw new Error('Choose an editable Markdown note.');
      // Selection can change while the asynchronous read is in flight.
      // Capture it again before replacing the view during a file refresh.
      remember();
      if (view) view.destroy();
      path = nextPath;
      collection = nextCollection;
      freshness = note.freshness;
      dirty = false;
      view = new EditorView({ parent: document.getElementById('secondaryEditor'), state: EditorState.create({
        doc: note.content,
        extensions: [history(), lineNumbers(), markdown(), EditorView.lineWrapping,
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.updateListener.of(update => {
            if (!update.docChanged) return;
            dirty = true;
            status.textContent = 'Unsaved edits';
            clearTimeout(timer);
            timer = setTimeout(() => { void flush(); }, 1500);
          })]
      }) });
      pane.hidden = false;
      document.body.classList.add('two-note-workspace');
      picker.value = path;
      status.textContent = 'Idle';
      let position = null;
      try { position = positions.get(collection, path)?.position; } catch (error) { report(error.message); }
      if (position) {
        const length = view.state.doc.length;
        view.dispatch({ selection: { anchor: Math.min(position.start, length), head: Math.min(position.end, length) } });
        view.requestMeasure({ read: () => null, write: () => {
          if (request !== revision || !view) return;
          view.scrollDOM.scrollTop = position.scrollTop;
          view.scrollDOM.scrollLeft = position.scrollLeft;
        } });
      }
      saveSession(path);
      if (focus) view.focus();
      return true;
    } catch (error) { status.textContent = error.message; return false; }
  }

  async function show() {
    const response = await window.api.listNotes();
    const notes = response.notes.filter(note => !note.path.startsWith('__virtual__/'));
    picker.replaceChildren(new Option('Choose a second note', ''));
    for (const note of notes) picker.add(new Option(note.title, note.path));
    pane.hidden = false;
    document.body.classList.add('two-note-workspace');
    let savedPath = null;
    try { savedPath = JSON.parse(localStorage.getItem(sessionKey) || '{}')[getCollection()]; } catch (error) { report(error.message); }
    if (path && collection === getCollection()) { picker.value = path; view.focus(); return; }
    if (savedPath && notes.some(note => note.path === savedPath) && savedPath !== getPrimaryPath()) await open(savedPath);
    else picker.focus();
  }

  async function close({ switching = false } = {}) {
    if (!(await flush()).ok) return false;
    remember();
    ++revision;
    if (view) view.destroy();
    view = null;
    path = null;
    collection = null;
    pane.hidden = true;
    document.body.classList.remove('two-note-workspace');
    if (!switching) saveSession(null);
    return true;
  }

  picker.addEventListener('change', () => { void open(picker.value); });
  document.getElementById('secondaryClose').addEventListener('click', () => { void close(); });
  document.getElementById('secondarySave').addEventListener('click', () => { void flush(); });
  document.getElementById('secondaryReload').addEventListener('click', () => { if (path) void open(path, { discard: true }); });
  window.addEventListener('beforeunload', remember);
  return { show, close, flush, remember, async refresh(changedPath) {
    if (path && (!changedPath || path === changedPath) && !dirty && !pending) await open(path, { focus: false });
  }, isFocused: () => Boolean(view && view.hasFocus), getPath: () => path, async restore() {
    try { if (JSON.parse(localStorage.getItem(sessionKey) || '{}')[getCollection()]) await show(); }
    catch (error) { report(error.message); }
  } };
}
