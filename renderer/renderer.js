// Confirm renderer.js is running
let scriptStatusEl = document.createElement('div');
scriptStatusEl.id = 'scriptStatus';
scriptStatusEl.style = 'background: #ffe0e0; color: #900; font-size: 16px; padding: 8px; border-bottom: 1px solid #c00;';
scriptStatusEl.textContent = 'renderer.js loaded and running.';
document.body.insertBefore(scriptStatusEl, document.body.firstChild);

const md = require('markdown-it')({ html:false, linkify:true, typographer:true });
const AutosaveManager = require('../src/autosaveManager');

const noteListEl = document.getElementById('noteList');
const editorEl = document.getElementById('editor');
const previewEl = document.getElementById('preview');
const searchInput = document.getElementById('searchInput');
const newNoteTitleInput = document.getElementById('newNoteTitle');
const createNoteBtn = document.getElementById('createNoteBtn');
const rebuildBtn = document.getElementById('rebuildBtn');
const saveBtn = document.getElementById('saveBtn');
const autosaveStatus = document.getElementById('autosaveStatus');
const noteTitleEl = document.getElementById('noteTitle');

// Add error message area
let errorMsgEl = document.getElementById('errorMsg');
if (!errorMsgEl) {
  errorMsgEl = document.createElement('div');
  errorMsgEl.id = 'errorMsg';
  errorMsgEl.style = 'color:red; font-size:14px; margin:8px;';
  document.body.insertBefore(errorMsgEl, document.body.firstChild);
}

let currentPath = null;
let currentContent = '';
let dirty = false;
let autosaveManager = null;
let autosaveSessionId = null;

async function loadNotes() {
  try {
    if (!window.api || !window.api.listNotes) {
      errorMsgEl.textContent = 'API not available. Electron preload may be misconfigured.';
      return;
    }
    const notes = await window.api.listNotes();
    noteListEl.innerHTML = '';
    notes.forEach(n => {
      const btn = document.createElement('button');
      btn.textContent = n.slug;
      btn.onclick = () => openNote(n.path);
      noteListEl.appendChild(btn);
    });
    errorMsgEl.textContent = '';
  } catch (e) {
    errorMsgEl.textContent = 'Error loading notes: ' + (e.message || e);
    console.error(e);
  }
}

async function openNote(relPath) {
  // Stop previous autosave session
  if (autosaveManager && autosaveSessionId) {
    autosaveManager.stopAutosave(autosaveSessionId);
    autosaveSessionId = null;
  }
  currentPath = relPath;
  const note = await window.api.readNote(relPath);
  currentContent = note.content;
  editorEl.value = note.content;
  editorEl.disabled = false;
  previewEl.innerHTML = '';
  renderPreview();
  dirty = false;
  saveBtn.disabled = true;
  autosaveStatus.textContent = 'Idle';
  // Show note title
  noteTitleEl.textContent = note.metadata && note.metadata.title ? note.metadata.title : relPath.split('/').pop().replace(/\.md$/,'');
  // Start new autosave session
  if (!autosaveManager) {
    autosaveManager = new AutosaveManager({
      updateNote: async (path, content) => {
        await window.api.saveNote(path, content);
      }
    });
  }
  autosaveSessionId = relPath;
  autosaveManager.startAutosave(
    autosaveSessionId,
    () => editorEl.value,
    relPath
  );
}

function renderPreview() {
  previewEl.innerHTML = md.render(editorEl.value);
}


editorEl.addEventListener('input', () => {
  if (editorEl.disabled) return;
  renderPreview();
  currentContent = editorEl.value;
  dirty = true;
  saveBtn.disabled = false;
  autosaveStatus.textContent = 'Editing...';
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


createNoteBtn.onclick = async () => {
  try {
    const title = (newNoteTitleInput.value || '').trim();
    if (!title) {
      errorMsgEl.textContent = 'Please enter a note title.';
      return;
    }
    if (!window.api || !window.api.createNote) {
      errorMsgEl.textContent = 'API not available. Cannot create note.';
      return;
    }
    const created = await window.api.createNote(title);
    await window.api.rebuildIndexes();
    await loadNotes();
    if (created && created.path) {
      await openNote(created.path);
    }
    newNoteTitleInput.value = '';
    errorMsgEl.textContent = '';
  } catch (e) {
    errorMsgEl.textContent = 'Error creating note: ' + (e.message || e);
    console.error(e);
  }
};

rebuildBtn.onclick = async () => {
  try {
    rebuildBtn.disabled = true;
    rebuildBtn.textContent = 'Rebuilding...';
    if (!window.api || !window.api.rebuildIndexes) {
      errorMsgEl.textContent = 'API not available. Cannot rebuild index.';
      rebuildBtn.disabled = false;
      rebuildBtn.textContent = 'Rebuild Index';
      return;
    }
    await window.api.rebuildIndexes();
    await loadNotes();
    rebuildBtn.textContent = 'Rebuild Index';
    rebuildBtn.disabled = false;
    errorMsgEl.textContent = '';
  } catch (e) {
    errorMsgEl.textContent = 'Error rebuilding index: ' + (e.message || e);
    rebuildBtn.textContent = 'Rebuild Index';
    rebuildBtn.disabled = false;
    console.error(e);
  }
};


saveBtn.onclick = async () => {
  if (!currentPath || editorEl.disabled) return;
  await window.api.saveNote(currentPath, editorEl.value);
  dirty = false;
  saveBtn.disabled = true;
  autosaveStatus.textContent = 'Saved';
  // Mark clean in autosaveManager
  if (autosaveManager && autosaveSessionId) {
    autosaveManager.markClean(autosaveSessionId, editorEl.value);
  }
};

saveBtn.disabled = true;

// Debug log function
function debugLog(msg) {
  const debugArea = document.getElementById('debugArea');
  if (debugArea) {
    debugArea.textContent = 'Debug log: ' + msg;
  }
  console.log('[DEBUG]', msg);
}

// Confirm renderer.js is running
scriptStatusEl.textContent = 'renderer.js loaded and running.';
debugLog('renderer.js loaded and running.');

// Example debug logs in key places:
// Add debugLog to error handling and major events
// (You can expand this as needed)

// In loadNotes()
// debugLog('Loading notes...');
// In openNote()
// debugLog('Opening note: ' + relPath);
// In createNoteBtn.onclick
// debugLog('Creating note: ' + title);
// In saveBtn.onclick
// debugLog('Saving note: ' + currentPath);
// In searchInput.addEventListener
// debugLog('Searching: ' + q);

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
    // Mark clean in autosaveManager
    if (autosaveManager && autosaveSessionId) {
      autosaveManager.markClean(autosaveSessionId, note.content);
    }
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

// Disable editor and preview until a note is loaded
editorEl.disabled = true;
// Confirm renderer.js is running
let scriptStatusEl = document.createElement('div');
scriptStatusEl.id = 'scriptStatus';
scriptStatusEl.style = 'background: #ffe0e0; color: #900; font-size: 16px; padding: 8px; border-bottom: 1px solid #c00;';
scriptStatusEl.textContent = 'renderer.js loaded and running.';
document.body.insertBefore(scriptStatusEl, document.body.firstChild);

// Use markdown-it from CDN for browser context
let md;
if (window.markdownit) {
  md = window.markdownit({ html:false, linkify:true, typographer:true });
} else {
  scriptStatusEl.textContent += ' (markdown-it not loaded)';
}

// AutosaveManager logic moved to preload or main process for best practices
