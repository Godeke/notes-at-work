const md = require('markdown-it')({ html:false, linkify:true, typographer:true });

const noteListEl = document.getElementById('noteList');
const editorEl = document.getElementById('editor');
const previewEl = document.getElementById('preview');
const searchInput = document.getElementById('searchInput');
const newNoteBtn = document.getElementById('newNoteBtn');
const rebuildBtn = document.getElementById('rebuildBtn');
const saveBtn = document.getElementById('saveBtn');
const autosaveStatus = document.getElementById('autosaveStatus');

let currentPath = null;
let currentContent = '';
let dirty = false;
let autosaveTimer = null;
const AUTOSAVE_DEBOUNCE = 1200; // ms

async function loadNotes() {
  const notes = await window.api.listNotes();
  noteListEl.innerHTML = '';
  notes.forEach(n => {
    const btn = document.createElement('button');
    btn.textContent = n.slug;
    btn.onclick = () => openNote(n.path);
    noteListEl.appendChild(btn);
  });
}

async function openNote(relPath) {
  currentPath = relPath;
  const note = await window.api.readNote(relPath);
  currentContent = note.content;
  editorEl.value = note.content;
  renderPreview();
}

function renderPreview() {
  previewEl.innerHTML = md.render(editorEl.value);
}

editorEl.addEventListener('input', () => {
  renderPreview();
  currentContent = editorEl.value;
  dirty = true;
  saveBtn.disabled = false;
  scheduleAutosave();
});

searchInput.addEventListener('input', async () => {
  const q = searchInput.value.trim();
  if (!q) { await loadNotes(); return; }
  const res = await window.api.search(q);
  const paths = new Set([...res.titleMatches, ...res.contentMatches]);
  noteListEl.innerHTML='';
  Array.from(paths).forEach(p => {
    const slug = p.split('/').pop().replace(/\.md$/,'');
    const btn = document.createElement('button');
    btn.textContent = slug;
    btn.onclick = () => openNote(p);
    noteListEl.appendChild(btn);
  });
});

newNoteBtn.onclick = async () => {
  const title = prompt('Title?');
  if (!title) return;
  const created = await window.api.createNote(title);
  await window.api.rebuildIndexes();
  await loadNotes();
  if (created && created.path) {
    await openNote(created.path);
  }
};

rebuildBtn.onclick = async () => {
  rebuildBtn.disabled = true;
  rebuildBtn.textContent = 'Rebuilding...';
  await window.api.rebuildIndexes();
  await loadNotes();
  rebuildBtn.textContent = 'Rebuild Index';
  rebuildBtn.disabled = false;
};

saveBtn.onclick = async () => {
  if (!currentPath) return;
  await window.api.saveNote(currentPath, editorEl.value);
  dirty = false;
  saveBtn.disabled = true;
  autosaveStatus.textContent = 'Saved';
};

saveBtn.disabled = true;

function scheduleAutosave() {
  if (!currentPath) return;
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveStatus.textContent = 'Editing...';
  autosaveTimer = setTimeout(runAutosave, AUTOSAVE_DEBOUNCE);
}

async function runAutosave() {
  if (!dirty || !currentPath) { autosaveStatus.textContent = 'Idle'; return; }
  autosaveStatus.textContent = 'Saving...';
  try {
    await window.api.saveNote(currentPath, editorEl.value);
    dirty = false;
    saveBtn.disabled = true;
    autosaveStatus.textContent = 'Saved';
  } catch (e) {
    autosaveStatus.textContent = 'Retrying...';
    setTimeout(runAutosave, 1000);
  }
}

// Listen for external changes from main watcher
const { ipcRenderer } = require('electron');
ipcRenderer.on('note-updated', async (e, relPath) => {
  if (relPath === currentPath && !dirty) {
    // reload if not locally dirty
    const note = await window.api.readNote(relPath);
    currentContent = note.content;
    editorEl.value = note.content;
    renderPreview();
    autosaveStatus.textContent = 'Updated externally';
  }
  await loadNotes();
});
ipcRenderer.on('note-added', async () => { await loadNotes(); });
ipcRenderer.on('note-removed', async (e, relPath) => {
  if (relPath === currentPath) {
    currentPath = null;
    editorEl.value = '';
    previewEl.innerHTML = '';
  }
  await loadNotes();
});

loadNotes();
