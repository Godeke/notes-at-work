// Renderer script (browser-only). Runs under contextIsolation with preload exposing window.api.
// Open DevTools (Ctrl+Shift+I) if the debug bar doesn't update.

window.addEventListener('DOMContentLoaded', () => {
  const debugArea = document.getElementById('debugArea');
  const debugLines = document.getElementById('debugLines');
  function log(msg){
    if(debugLines){
      const line = document.createElement('div');
      const ts = new Date().toISOString().split('T')[1].replace('Z','');
      line.textContent = `[${ts}] ${msg}`;
      debugLines.appendChild(line);
      // keep last 200 lines
      while (debugLines.children.length > 200) debugLines.removeChild(debugLines.firstChild);
      debugArea.scrollTop = debugArea.scrollHeight;
    }
  }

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

  let currentPath = null;
  let dirty = false;
  let autosaveTimer = null;
  const AUTOSAVE_MS = 1500;

  function createMdInstance() { return window.markdownit && window.markdownit({ html:false, linkify:true, typographer:true }); }
  let mdInstance = createMdInstance();
  if(!mdInstance){ // Lazy-load markdown-it if not already present
    const s=document.createElement('script');
    s.src='https://cdn.jsdelivr.net/npm/markdown-it/dist/markdown-it.min.js';
    s.onload=()=>{ mdInstance = createMdInstance(); renderPreview(); log('markdown-it loaded'); };
    s.onerror=()=>log('Failed to load markdown-it CDN');
    document.head.appendChild(s);
  } else {
    log('markdown-it present inline');
  }

  async function loadNotes(){ // Populate note list
    try {
      if(!window.api){ log('window.api missing'); return; }
      const notes = await window.api.listNotes();
      noteListEl.innerHTML='';
      notes.forEach(n => {
        const btn = document.createElement('button');
        btn.textContent = n.slug;
        btn.onclick = () => openNote(n.path);
        noteListEl.appendChild(btn);
      });
      log('Loaded notes: ' + notes.length);
    } catch(e){ log('loadNotes error: ' + e.message); }
  }

  function renderPreview(){
    if(!mdInstance) return;
    previewEl.innerHTML = mdInstance.render(editorEl.value || '');
  }

  async function openNote(relPath){ // Load a note into editor
    try {
      const note = await window.api.readNote(relPath);
      currentPath = relPath;
      editorEl.value = note.content;
      editorEl.disabled = false;
      noteTitleEl.textContent = (note.metadata && note.metadata.title) || relPath.split('/').pop().replace(/\.md$/,'');
      dirty = false;
      saveBtn.disabled = true;
      autosaveStatus.textContent = 'Idle';
      renderPreview();
      log('Opened note ' + relPath);
    } catch(e){ log('openNote error: ' + e.message); }
  }

  function scheduleAutosave(){ // Debounced autosave timer
    if(!currentPath) return;
    if(autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(runAutosave, AUTOSAVE_MS);
  }
  async function runAutosave(){
    if(!dirty || !currentPath) return;
    autosaveStatus.textContent = 'Saving...';
    try {
      await window.api.saveNote(currentPath, editorEl.value);
      dirty = false;
      saveBtn.disabled = true;
      autosaveStatus.textContent = 'Saved';
      log('Autosaved ' + currentPath);
    } catch(e){ autosaveStatus.textContent='Autosave failed'; log('autosave error: '+e.message); }
  }

  editorEl.addEventListener('input', () => {
    if(editorEl.disabled) return;
    dirty = true;
    saveBtn.disabled = false;
    autosaveStatus.textContent = 'Editing...';
    renderPreview();
    scheduleAutosave();
  });

  searchInput.addEventListener('input', async () => { // Live search
    const q = searchInput.value.trim();
    if(!q){ loadNotes(); return; }
    try {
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
      log('Search results: ' + paths.size);
    } catch(e){ log('search error: ' + e.message); }
  });

  createNoteBtn.onclick = async () => { // Create new note
    const title = (newNoteTitleInput.value||'').trim();
    if(!title){ log('No title'); return; }
    try {
      const created = await window.api.createNote(title);
      await window.api.rebuildIndexes();
      await loadNotes();
      if(created && created.path) openNote(created.path);
      newNoteTitleInput.value='';
      log('Created note');
    } catch(e){ log('create note error: ' + e.message); }
  };

  saveBtn.onclick = async () => { // Manual save
    if(!currentPath) return;
    try {
      await window.api.saveNote(currentPath, editorEl.value);
      dirty = false; saveBtn.disabled = true; autosaveStatus.textContent='Saved'; log('Manual save');
    } catch(e){ log('save error: ' + e.message); }
  };

  rebuildBtn.onclick = async () => { // Rebuild indexes
    rebuildBtn.disabled = true; rebuildBtn.textContent='Rebuilding...';
    try { await window.api.rebuildIndexes(); await loadNotes(); log('Rebuilt indexes'); }
    catch(e){ log('rebuild error: ' + e.message); }
    rebuildBtn.textContent='Rebuild Index'; rebuildBtn.disabled=false;
  };

  // Initialize
  editorEl.disabled = true;
  if (window.api) { loadNotes(); log('Ready'); } else { log('window.api missing'); }
});
// End of file
