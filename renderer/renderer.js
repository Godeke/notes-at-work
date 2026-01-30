// Renderer script (browser-only). Runs under contextIsolation with preload exposing window.api.
// Open DevTools (Ctrl+Shift+I) if the debug bar doesn't update.

window.addEventListener('DOMContentLoaded', () => {
  // TEST: Immediate logging to verify logging system works
  console.log('RENDERER: DOMContentLoaded event fired');
  console.log('RENDERER: window.api available:', !!window.api);
  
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
    
    // Also send to main process log file
    if (window.api && window.api.logMessage) {
      window.api.logMessage('log', msg);
    }
  }

  // Override console methods to echo and send to main process
  const origLog = console.log;
  const origError = console.error;
  const origWarn = console.warn;
  const origInfo = console.info;
  function sendLog(level, ...args) {
    const msg = args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    if (window.api && window.api.logMessage) {
      window.api.logMessage(level, msg);
    }
  }
  console.log = (...args) => {
    origLog(...args);
    log(args.join(' '));
    sendLog('log', ...args);
  };
  console.error = (...args) => {
    origError(...args);
    log('[ERROR] ' + args.join(' '));
    sendLog('error', ...args);
  };
  console.warn = (...args) => {
    origWarn(...args);
    log('[WARN] ' + args.join(' '));
    sendLog('warn', ...args);
  };
  console.info = (...args) => {
    origInfo(...args);
    log('[INFO] ' + args.join(' '));
    sendLog('info', ...args);
  };

  // TEST: Verify console overrides are working
  console.log('RENDERER: Console overrides installed, testing logging system');
  
  // Test API availability
  console.log('RENDERER: window.api available:', !!(window.api));
  console.log('RENDERER: window.api.logMessage available:', !!(window.api && window.api.logMessage));
  
  // Direct test of logging API
  if (window.api && window.api.logMessage) {
    window.api.logMessage('log', 'RENDERER: Direct API test - this should appear in logs');
  } else {
    console.log('RENDERER: ERROR - API not available for logging');
  }
  
  log('RENDERER: Direct log function test');

  const noteListEl = document.getElementById('noteList');
  const editorEl = document.getElementById('editor');
  const previewEl = document.getElementById('preview');
  const searchInput = document.getElementById('searchInput');
  const newNoteTitleInput = document.getElementById('newNoteTitle');
  const createNoteBtn = document.getElementById('createNoteBtn');
  const saveBtn = document.getElementById('saveBtn');
  const renameBtn = document.getElementById('renameBtn');
  const deleteBtn = document.getElementById('deleteBtn');
  const attachBtn = document.getElementById('attachBtn');
  const debugBtn = document.getElementById('debugBtn');
  const filePicker = document.getElementById('filePicker');
  const autosaveStatus = document.getElementById('autosaveStatus');
  const noteTitleEl = document.getElementById('noteTitle');
  const attachmentsEl = document.getElementById('attachments');
  const linkSuggestEl = document.getElementById('linkSuggest');
  const backlinksBody = document.getElementById('backlinks-body');
  const editorCtxMenu = document.getElementById('editorCtxMenu');
  const collectionPathEl = document.getElementById('collectionPath');
  // Formatting buttons
  // Formatting buttons removed from toolbar; context menu still uses same logic via simulated clicks.
  const fmtBold = null;
  const fmtItalic = null;
  const fmtHeading = null;
  const fmtLink = null;
  const fmtImage = null;
  let allNotesCache = [];
  let slugToPath = {};
  let linkSuggestActive = false;
  let linkTriggerPos = -1; // index in textarea value where [[ started
  let linkQuery = '';
  let linkStats = {}; // persistent link graph snapshot
  
  // Expose some globals for UI automation
  window.linkStats = linkStats;
  window.currentPath = null;
  window.slugToPath = {};
  window.dirty = false;
  
  // Function to update collection display
  async function updateCollectionDisplay() {
    try {
      const collectionInfo = await window.api.getCurrentCollection();
      if (collectionInfo.path) {
        const displayPath = collectionInfo.path.length > 40 
          ? '...' + collectionInfo.path.slice(-37)
          : collectionInfo.path;
        collectionPathEl.textContent = displayPath;
        collectionPathEl.title = collectionInfo.path;
      } else {
        collectionPathEl.textContent = 'Default Collection';
        collectionPathEl.title = 'Using default collection';
      }
    } catch (error) {
      collectionPathEl.textContent = 'Collection Error';
      collectionPathEl.title = 'Error loading collection info';
      log('Error updating collection display: ' + error.message);
    }
  }
  
  function updateGlobalCurrentPath(path) {
    currentPath = path;
    window.currentPath = currentPath;
  }
  
  function updateGlobalSlugToPath(mapping) {
    slugToPath = mapping;
    window.slugToPath = slugToPath;
  }
  
  function updateGlobalDirty(isDirty) {
    dirty = isDirty;
    window.dirty = dirty;
  }
  
  function updateGlobalLinkStats(stats) {
    linkStats = stats;
    window.linkStats = linkStats;
  }

  let currentPath = null;
  let dirty = false;
  let autosaveTimer = null;
  const AUTOSAVE_MS = 1500;

  // Helper: safe base64 encoding for arbitrary file size without spreading huge arrays
  function fileToBase64(file){
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = reader.result || '';
        const idx = typeof res === 'string' ? res.indexOf(',') : -1;
        resolve(idx >= 0 ? res.slice(idx + 1) : res); // strip data: prefix
      };
      reader.onerror = () => reject(reader.error || new Error('File read failed'));
      reader.readAsDataURL(file);
    });
  }

  function createMdInstance() { return window.markdownit && window.markdownit({ html:true, linkify:true, typographer:true }); }
  let mdInstance = createMdInstance();
  if (!mdInstance) {
    log('ERROR: markdown-it not loaded!');
  } else {
    log('markdown-it loaded successfully');
  }

  async function loadNotes(){ // Populate note list using linkStats
    try {
      if(!window.api){ log('window.api missing'); return; }
  const res = await window.api.listNotes();
  const notes = Array.isArray(res) ? res : (res.notes || []);
  log(`loadNotes: received ${notes.length} notes, has linkStats: ${!!res.linkStats}`);
  
  if(res.linkStats) {
    updateGlobalLinkStats(res.linkStats); // initial snapshot
    log(`loadNotes: linkStats loaded with ${Object.keys(linkStats).length} entries`);
    // Log a few sample entries for debugging
    Object.keys(linkStats).slice(0, 3).forEach(slug => {
      const stats = linkStats[slug];
      log(`  ${slug}: inbound=${stats.inbound}, inboundFrom=[${(stats.inboundFrom || []).join(',')}]`);
    });
  } else {
    log('loadNotes: no linkStats in response');
  }
  
  allNotesCache = notes.map(n=>n.slug);
  updateGlobalSlugToPath(Object.fromEntries(notes.map(n=>[n.slug,n.path])));
  log(`loadNotes: slugToPath mapping: ${JSON.stringify(slugToPath)}`);
  
  renderNoteListWithBadges(notes);
  log('Loaded notes: ' + notes.length + ' (linkStats slugs=' + Object.keys(linkStats||{}).length + ')');
    } catch(e){ log('loadNotes error: ' + e.message); }
  }

  async function renderPreview(){
    if(!mdInstance) {
      log('renderPreview: markdown-it instance not available!');
      return;
    }
    
    const markdown = editorEl.value || '';
    log('renderPreview: Input markdown length:', markdown.length);
    
    // Check if there are image references in the markdown
    const imageMatches = markdown.match(/!\[([^\]]*)\]\(([^)]+)\)/g);
    if (imageMatches) {
      log('renderPreview: Found image markdown:', imageMatches);
    } else {
      log('renderPreview: No image markdown found in input');
    }
    
    const html = mdInstance.render(markdown);
    log('renderPreview: Rendered HTML length:', html.length);
    
    // Check if images were rendered as HTML
    const imgMatches = html.match(/<img[^>]*>/g);
    if (imgMatches) {
      log('renderPreview: Found img tags in HTML:', imgMatches);
    } else {
      log('renderPreview: No img tags found in rendered HTML');
    }
    
    previewEl.innerHTML = html;
    enhancePreviewLinks();
    await fixAttachmentImages();
  }

  async function openNote(relPath){ // Load a note into editor
    try {
      log(`openNote: loading ${relPath}`);
      const note = await window.api.readNote(relPath);
      updateGlobalCurrentPath(relPath);
      editorEl.value = note.content;
      editorEl.disabled = false;
      if (attachBtn) attachBtn.disabled = false;
      renameBtn.disabled = false;
      deleteBtn.disabled = false;
      noteTitleEl.textContent = (note.metadata && note.metadata.title) || relPath.split('/').pop().replace(/\.md$/,'');
      updateGlobalDirty(false);
      saveBtn.disabled = true;
      autosaveStatus.textContent = 'Idle';
      await renderPreview();
      log('Opened note ' + relPath);
      
      const slug = relPath.split('/').pop().replace(/\.md$/,'');
      const currentStats = linkStats[slug];
      log(`openNote: current note (${slug}) linkStats: inbound=${currentStats?.inbound}, inboundFrom=[${(currentStats?.inboundFrom || []).join(',')}]`);
      
      await refreshAttachments();
      refreshBacklinksPanel(); // uses current linkStats snapshot (updated on loadNotes/save)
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
    
    // Extract slug early for consistent use throughout function
    const slug = currentPath.split('/').pop().replace(/\.md$/,'');
    
    // UI EVENT LOGGING: Track backlinks state during auto-save
    const preAutosaveStats = linkStats[slug];
    log(`UI-EVENT: Auto-save STARTING for ${slug}`);
    log(`UI-STATE: Before auto-save - ${slug} has ${preAutosaveStats?.inbound || 0} backlinks`);
    
    try {
      log(`runAutosave: saving ${currentPath}`);
      const res = await window.api.saveNote(currentPath, editorEl.value);
      
      // Trust backend response directly - no validation needed
      updateGlobalLinkStats(res.linkStats); 
      log(`runAutosave: linkStats updated from backend`);
      
      const currentStats = linkStats[slug];
      log(`runAutosave: current note (${slug}) stats: inbound=${currentStats?.inbound}, inboundFrom=[${(currentStats?.inboundFrom || []).join(',')}]`);
      
      updateNoteListBadges(); 
      refreshBacklinksPanel(); 
      
      updateGlobalDirty(false);
      saveBtn.disabled = true;
      autosaveStatus.textContent = 'Saved';
      
      const inboundCount = (linkStats[slug] && linkStats[slug].inbound) || 0;
      log('Autosaved ' + currentPath + ' (inbound=' + inboundCount + ')');
    } catch(e){ 
      autosaveStatus.textContent='Autosave failed'; 
      log('autosave error: '+e.message); 
    }
  }



  editorEl.addEventListener('input', () => {
    if(editorEl.disabled) return;
    
    // UI EVENT LOGGING: Track user input
    const currentSlug = currentPath ? currentPath.split('/').pop().replace(/\.md$/,'') : 'unknown';
    const currentStats = linkStats[currentSlug];
    log(`UI-EVENT: User input detected in ${currentSlug} (has ${currentStats?.inbound || 0} backlinks)`);
    
    updateGlobalDirty(true);
    saveBtn.disabled = false;
    autosaveStatus.textContent = 'Editing...';
    log('Input event: rendering preview and scheduling autosave');
    renderPreview(); // async but no need to await in input handler
    scheduleAutosave();
    handleLinkSuggestion();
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
      
      // Trust backend response directly - no validation needed
      linkStats = created.linkStats;
      log(`Create note: linkStats updated from backend`);
      
      await loadNotes(); // loadNotes will render using updated linkStats
      if(created && created.path) openNote(created.path);
      newNoteTitleInput.value='';
      log('Created note');
    } catch(e){ log('create note error: ' + e.message); }
  };

  saveBtn.onclick = async () => { // Manual save
    if(!currentPath) return;
    try {
      const res = await window.api.saveNote(currentPath, editorEl.value);
      
      // Trust backend response directly - no validation needed
      linkStats = res.linkStats; 
      log(`Manual save: linkStats updated from backend`);
      updateNoteListBadges(); 
      refreshBacklinksPanel(); 
      
      dirty = false; saveBtn.disabled = true; autosaveStatus.textContent='Saved';
      const slug = currentPath.split('/').pop().replace(/\.md$/,'');
      const inboundCount = (linkStats[slug] && linkStats[slug].inbound) || 0;
      log('Manual save (inbound=' + inboundCount + ')');
    } catch(e){ log('save error: ' + e.message); }
  };

  renameBtn.onclick = async () => { // Rename note
    if (!currentPath) return;
    
    const currentTitle = noteTitleEl.textContent;
    showRenameModal(currentTitle);
  };
  
  // Rename modal functionality
  function showRenameModal(currentTitle) {
    const modal = document.getElementById('renameModal');
    const input = document.getElementById('renameInput');
    const confirmBtn = document.getElementById('renameConfirmBtn');
    const cancelBtn = document.getElementById('renameCancelBtn');
    
    if (!modal || !input || !confirmBtn || !cancelBtn) {
      log('Rename modal elements not found');
      return;
    }
    
    // Set up the modal
    input.value = currentTitle;
    modal.style.display = 'block';
    
    // Focus and select the input text
    setTimeout(() => {
      input.focus();
      input.select();
    }, 100);
    
    // Handle confirm
    const handleConfirm = async () => {
      const newTitle = input.value.trim();
      
      if (!newTitle || newTitle === currentTitle) {
        hideRenameModal();
        return; // User cancelled or didn't change title
      }
      
      hideRenameModal();
      await performRename(currentTitle, newTitle);
    };
    
    // Handle cancel
    const handleCancel = () => {
      hideRenameModal();
    };
    
    // Handle escape key
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        handleCancel();
      } else if (e.key === 'Enter') {
        handleConfirm();
      }
    };
    
    // Add event listeners
    confirmBtn.onclick = handleConfirm;
    cancelBtn.onclick = handleCancel;
    document.addEventListener('keydown', handleKeyDown);
    
    // Click outside to cancel
    modal.onclick = (e) => {
      if (e.target === modal) {
        handleCancel();
      }
    };
    
    // Cleanup function
    function hideRenameModal() {
      modal.style.display = 'none';
      confirmBtn.onclick = null;
      cancelBtn.onclick = null;
      modal.onclick = null;
      document.removeEventListener('keydown', handleKeyDown);
    }
  }
  
  async function performRename(currentTitle, newTitle) {
    try {
      log(`Renaming note from "${currentTitle}" to "${newTitle}"`);
      
      // Save current editor content first if dirty
      if (dirty) {
        await window.api.saveNote(currentPath, editorEl.value);
        dirty = false;
        saveBtn.disabled = true;
      }
      
      const result = await window.api.renameNote(currentPath, newTitle);
      
      if (result.error) {
        log('Rename error: ' + result.error);
        alert('Failed to rename note: ' + result.error);
        return;
      }
      
      log(`Note renamed successfully: ${result.oldSlug} → ${result.newSlug}`);
      
      // Update UI state
      if (result.linkStats) {
        updateGlobalLinkStats(result.linkStats);
        updateNoteListBadges();
        refreshBacklinksPanel();
      }
      
      // Update current path and title
      updateGlobalCurrentPath(result.newPath);
      noteTitleEl.textContent = newTitle;
      
      // Refresh the note list to show the new name
      await loadNotes();
      
      log('Rename completed and UI updated');
    } catch (e) {
      log('Rename error: ' + e.message);
      alert('Failed to rename note: ' + e.message);
    }
  }

  // Delete button handler
  deleteBtn.onclick = async () => {
    if (!currentPath) return;
    
    const currentTitle = noteTitleEl.textContent;
    showDeleteModal(currentTitle, currentPath);
  };
  
  // Delete modal functionality
  function showDeleteModal(noteTitle, notePath) {
    const modal = document.getElementById('deleteModal');
    const titleEl = document.getElementById('deleteNoteTitle');
    const confirmBtn = document.getElementById('deleteConfirmBtn');
    const cancelBtn = document.getElementById('deleteCancelBtn');
    
    if (!modal || !titleEl || !confirmBtn || !cancelBtn) {
      log('Delete modal elements not found');
      return;
    }
    
    // Set up the modal
    titleEl.textContent = noteTitle;
    modal.style.display = 'block';
    
    // Focus the cancel button by default (safer default)
    setTimeout(() => {
      cancelBtn.focus();
    }, 100);
    
    // Handle confirm
    const handleConfirm = async () => {
      hideDeleteModal();
      await performDelete(notePath);
    };
    
    // Handle cancel
    const handleCancel = () => {
      hideDeleteModal();
    };
    
    // Handle escape key
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        handleCancel();
      }
    };
    
    // Add event listeners
    confirmBtn.onclick = handleConfirm;
    cancelBtn.onclick = handleCancel;
    document.addEventListener('keydown', handleKeyDown);
    
    // Click outside to cancel
    modal.onclick = (e) => {
      if (e.target === modal) {
        handleCancel();
      }
    };
    
    // Cleanup function
    function hideDeleteModal() {
      modal.style.display = 'none';
      confirmBtn.onclick = null;
      cancelBtn.onclick = null;
      modal.onclick = null;
      document.removeEventListener('keydown', handleKeyDown);
    }
  }
  
  // Handle successful deletion - update UI state
  async function handleDeleteSuccess(linkStats) {
    log('handleDeleteSuccess: updating UI after successful deletion');
    
    // Clear editor and current note state
    updateGlobalCurrentPath(null);
    editorEl.value = '';
    editorEl.disabled = true;
    previewEl.innerHTML = '';
    noteTitleEl.textContent = '';
    
    // Update global state variables
    updateGlobalDirty(false);
    saveBtn.disabled = true;
    renameBtn.disabled = true;
    deleteBtn.disabled = true;
    if (attachBtn) attachBtn.disabled = true;
    autosaveStatus.textContent = 'Idle';
    
    // Update link statistics from backend response
    if (linkStats) {
      updateGlobalLinkStats(linkStats);
      log('handleDeleteSuccess: link statistics updated');
      updateNoteListBadges();
    }
    
    // Update backlinks panel (clear it since no note is open)
    if (backlinksBody) {
      backlinksBody.textContent = 'None';
      log('handleDeleteSuccess: backlinks panel cleared');
    }
    
    // Refresh note list to remove deleted note
    await loadNotes();
    log('handleDeleteSuccess: note list refreshed');
    
    // Show success message
    alert('Note deleted successfully');
    log('handleDeleteSuccess: UI update complete');
  }
  
  // Perform the actual deletion
  async function performDelete(notePath) {
    try {
      log(`performDelete: deleting ${notePath}`);
      
      // Call the delete API
      const result = await window.api.deleteNote(notePath);
      
      // Handle error response
      if (!result.ok || result.error) {
        const errorMsg = result.error || 'Unknown error occurred during deletion';
        log('Delete error: ' + errorMsg);
        alert('Failed to delete note: ' + errorMsg);
        return;
      }
      
      log(`Note deleted successfully: ${notePath}`);
      
      // Handle success - delegate to handleDeleteSuccess
      await handleDeleteSuccess(result.linkStats);
      
    } catch (e) {
      log('Delete error: ' + e.message);
      alert('Failed to delete note: ' + e.message);
    }
  }

  if (attachBtn) {
    attachBtn.onclick = () => {
      if (!currentPath) return;
      filePicker.click();
    };
  }

  if (debugBtn) {
    debugBtn.onclick = async () => {
      log('Debug button clicked');
    };
  }

  if (filePicker) {
    filePicker.addEventListener('change', async () => {
      if (!filePicker.files || !filePicker.files[0] || !currentPath) return;
      const file = filePicker.files[0];
      try {
  if (file.size > 5 * 1024 * 1024) { log('Attachment too large (>5MB): ' + file.name); return; }
  const base64 = await fileToBase64(file);
  log('Uploading attachment ' + file.name + ' (' + file.size + ' bytes)');
        const res = await window.api.attachFile(currentPath, file.name, base64);
    if (res && res.error) { log('Attachment error: ' + res.error); return; }
    const relPath = res.path;
    const fileUrl = res.fileUrl;
  const isImage = /\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(file.name);
  const snippet = isImage ? `![${file.name}](${fileUrl})` : `[${file.name}](${relPath})`;
  // Append markdown reference at end
  editorEl.value = (editorEl.value.trimEnd() + `\n\n${snippet}\n`).trimStart();
        await renderPreview();
        dirty = true;
        await window.api.saveNote(currentPath, editorEl.value);
        dirty = false; saveBtn.disabled = true; autosaveStatus.textContent='Saved';
  log('Attachment inserted: ' + relPath);
  await refreshAttachments();
      } catch (e) {
        log('Attachment failed: ' + e.message);
      } finally {
        filePicker.value = '';
      }
    });
  }

  // Drag & Drop support for attachments
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (!currentPath) return; // ignore if no note open
    document.body.classList.add('drag-over');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.target === document.body) document.body.classList.remove('drag-over');
  });
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    document.body.classList.remove('drag-over');
    if (!currentPath || !e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    const files = Array.from(e.dataTransfer.files);
    for (const file of files) {
      try {
  if (file.size > 5 * 1024 * 1024) { log('Attachment too large (>5MB): ' + file.name); continue; }
  const base64 = await fileToBase64(file);
  log('Dropping attachment ' + file.name + ' (' + file.size + ' bytes)');
        const res = await window.api.attachFile(currentPath, file.name, base64);
  if (res && res.error) { log('Attachment error: ' + res.error); continue; }
  const relPath = res.path;
  const fileUrl = res.fileUrl;
        const isImage = /\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(file.name);
        const snippet = isImage ? `![${file.name}](${fileUrl})` : `[${file.name}](${relPath})`;
        editorEl.value = (editorEl.value.trimEnd() + `\n\n${snippet}\n`).trimStart();
        await renderPreview();
        dirty = true;
      } catch (err) {
        log('Drop attach failed: ' + err.message);
      }
    }
    if (dirty) {
      try { await window.api.saveNote(currentPath, editorEl.value); dirty = false; saveBtn.disabled = true; autosaveStatus.textContent='Saved'; log('Dropped files saved'); } catch(e){ log('Save after drop failed: ' + e.message); }
    }
  await refreshAttachments();
  });

  // Initialize
  editorEl.disabled = true;
  if (attachBtn) attachBtn.disabled = true;
  renameBtn.disabled = true;
  deleteBtn.disabled = true;
  if (window.api) { 
    updateCollectionDisplay();
    loadNotes(); 
    log('Ready'); 
  } else { 
    log('window.api missing'); 
  }

  // Listen for menu commands from main process
  if (window.api && window.api.onMenuCommand) {
    window.api.onMenuCommand((command) => {
      if (command === 'toggle-debug') {
        toggleDebugWindow();
      }
    });
  }

  // Listen for index rebuilds triggered from menu
  if (window.api && window.api.onIndexesRebuilt) {
    window.api.onIndexesRebuilt(() => {
      loadNotes();
      log('Indexes rebuilt from menu');
    });
  }

  // Listen for collection changes
  if (window.api && window.api.onCollectionChanged) {
    window.api.onCollectionChanged((data) => {
      log(`Collection changed to: ${data.collection}`);
      if (data.validation && data.validation.message) {
        log(`Collection info: ${data.validation.message}`);
      }
      
      // Reset current state
      currentPath = null;
      updateGlobalCurrentPath(null);
      dirty = false;
      updateGlobalDirty(false);
      
      // Clear editor
      editorEl.value = '';
      editorEl.disabled = true;
      previewEl.innerHTML = '';
      noteTitleEl.textContent = '';
      backlinksBody.textContent = 'None';
      
      // Update UI
      saveBtn.disabled = true;
      renameBtn.disabled = true;
      deleteBtn.disabled = true;
      attachBtn.disabled = true;
      autosaveStatus.textContent = 'Idle';
      
      // Update collection display
      updateCollectionDisplay();
      
      // Reload notes from new collection
      loadNotes();
      log('Collection switched successfully');
    });
  }

  function toggleDebugWindow() {
    if(debugArea.style.display==='none'){
      debugArea.style.display='block';
      document.body.style.paddingBottom='170px';
      log('Debug window shown');
    } else {
      debugArea.style.display='none';
      document.body.style.paddingBottom='0';
      log('Debug window hidden');
    }
  }

  // ---- Formatting helpers ----
  function applyWrap(prefix, suffix, placeholder){
    if(editorEl.disabled) return;
    const start = editorEl.selectionStart;
    const end = editorEl.selectionEnd;
    const val = editorEl.value;
    const selected = val.slice(start,end) || placeholder || '';
    const insert = prefix + selected + suffix;
    editorEl.value = val.slice(0,start) + insert + val.slice(end);
    const caret = start + insert.length;
    editorEl.selectionStart = editorEl.selectionEnd = caret;
    dirty = true; saveBtn.disabled=false; renderPreview(); scheduleAutosave(); // async but no await needed for immediate UI
  }

  function applyLinePrefix(prefix){
    if(editorEl.disabled) return;
    const start = editorEl.selectionStart;
    const val = editorEl.value;
    // find line start
    const lineStart = val.lastIndexOf('\n', start-1) + 1;
    const already = val.slice(lineStart).startsWith(prefix);
    if(already){ // toggle off
      editorEl.value = val.slice(0,lineStart) + val.slice(lineStart+prefix.length);
      editorEl.selectionStart = editorEl.selectionEnd = start - prefix.length;
    } else {
      editorEl.value = val.slice(0,lineStart) + prefix + val.slice(lineStart);
      editorEl.selectionStart = editorEl.selectionEnd = start + prefix.length;
    }
    dirty = true; saveBtn.disabled=false; renderPreview(); scheduleAutosave(); // async but no await needed for immediate UI
  }

  // Inline functions for context menu actions (no toolbar buttons now)
  function doBold(){ applyWrap('**','**','bold'); }
  function doItalic(){ applyWrap('*','*','italic'); }
  function doHeading(){ applyLinePrefix('# '); }
  function doLink(){
    if(editorEl.disabled) return;
    const url = prompt('Link URL:','https://');
    if(!url) return;
    const start = editorEl.selectionStart;
    const end = editorEl.selectionEnd;
    const val = editorEl.value;
    const selected = val.slice(start,end) || 'text';
    const insert = `[${selected}](${url})`;
    editorEl.value = val.slice(0,start) + insert + val.slice(end);
    const caret = start + insert.length;
    editorEl.selectionStart = editorEl.selectionEnd = caret;
    dirty = true; saveBtn.disabled=false; renderPreview(); scheduleAutosave(); // async but no await needed for immediate UI
  }
  function doImage(){
    if(editorEl.disabled) return;
    const url = prompt('Image path or URL:','');
    if(!url) return;
    applyWrap('![',' ](' + url + ')','alt');
  }

  // ---- Context menu for editor ----
  editorEl.addEventListener('contextmenu', (e)=>{
    e.preventDefault();
    if(!editorCtxMenu) return;
    const x = e.clientX; const y = e.clientY;
    editorCtxMenu.style.left = x+'px';
    editorCtxMenu.style.top = y+'px';
    editorCtxMenu.style.display='block';
  });
  document.addEventListener('click', (e)=>{
    if(editorCtxMenu && editorCtxMenu.style.display==='block'){
      if(!editorCtxMenu.contains(e.target)) editorCtxMenu.style.display='none';
    }
  });
  if(editorCtxMenu){
    editorCtxMenu.addEventListener('click', (e)=>{
      const act = e.target && e.target.dataset.action;
      if(!act) return;
      editorCtxMenu.style.display='none';
  if(act==='bold') doBold();
  else if(act==='italic') doItalic();
  else if(act==='heading') doHeading();
  else if(act==='link') doLink();
  else if(act==='image') doImage();
    });
  }

  async function refreshAttachments(){
    if (!attachmentsEl || !currentPath || !window.api.listAttachments) return;
    try {
      const list = await window.api.listAttachments(currentPath);
      // Preserve header element if present
      attachmentsEl.innerHTML = '';
      const header = document.createElement('span');
      header.id = 'attachments-header';
      header.style.fontWeight = 'bold';
      header.style.marginRight = '8px';
      header.textContent = 'Attachments:';
      attachmentsEl.appendChild(header);
      if (!list.length) {
        const empty = document.createElement('span');
        empty.id = 'attachments-empty';
        empty.style.color = '#777';
        empty.textContent = 'None';
        attachmentsEl.appendChild(empty);
        return;
      }
      list.forEach(att => {
        const pill = document.createElement('button');
        pill.textContent = att.name;
        pill.style.cssText = 'border:1px solid #bbb; background:#fff; padding:2px 6px; cursor:pointer; font-size:12px; border-radius:4px;';
        pill.title = 'Open attachment';
        pill.onclick = () => {
      window.open(att.fileUrl || att.path);
        };
        attachmentsEl.appendChild(pill);
      });
    } catch (e) {
      attachmentsEl.textContent = 'Error loading attachments';
    }
  }

  function refreshBacklinksPanel(){
    if(!backlinksBody || !currentPath) {
      log('refreshBacklinksPanel: EARLY EXIT - missing backlinksBody or currentPath');
      return;
    }
    const currentSlug = currentPath.split('/').pop().replace(/\.md$/,'');
    
    // Trust backend linkStats directly - single source of truth
    const inbound = linkStats[currentSlug].inboundFrom;
    
    log(`refreshBacklinksPanel: slug=${currentSlug}, inbound=[${inbound.join(',')}]`);
    
    backlinksBody.innerHTML='';
    if(!inbound.length){ 
      log('  Setting backlinks to "None" (no inbound links)');
      backlinksBody.textContent='None'; 
      return; 
    }
    
    log(`  Processing ${inbound.length} inbound links`);
    inbound.forEach(slug => {
      const path = slugToPath[slug];
      log(`    ${slug} -> ${path}`);
      if(!path) return;
      const a = document.createElement('a');
      a.href='#'+slug;
      a.textContent=slug;
      a.style.display='inline-block';
      a.style.marginRight='8px';
      a.onclick=(e)=>{ e.preventDefault(); openNote(path); };
      backlinksBody.appendChild(a);
    });
    log(`  Backlinks panel updated with ${backlinksBody.children.length} links`);
  }


  function renderNoteListWithBadges(notes){
    noteListEl.innerHTML='';
    notes.forEach(n => {
      const btn = document.createElement('button');
      const slug = n.slug;
      const count = (linkStats[slug] && linkStats[slug].inbound) || 0;
      btn.dataset.slug = slug;
      btn.innerHTML = count > 0 ? `${slug} <span class="inbound-badge" style="float:right; background:#eef; color:#225; padding:0 4px; border-radius:10px; font-size:10px;">${count}</span>` : slug;
      btn.onclick = () => openNote(n.path);
      noteListEl.appendChild(btn);
    });
  }

  function updateNoteListBadges(){
    [...noteListEl.querySelectorAll('button')].forEach(btn => {
      const slug = btn.dataset.slug;
      if(!slug) return;
      const count = (linkStats[slug] && linkStats[slug].inbound) || 0;
      btn.innerHTML = count > 0 ? `${slug} <span class="inbound-badge" style="float:right; background:#eef; color:#225; padding:0 4px; border-radius:10px; font-size:10px;">${count}</span>` : slug;
    });
  }

  function enhancePreviewLinks(){
    // Convert [[slug]] patterns in rendered HTML (still plain text) into anchor tags
    // Simple regex pass: find [[...]] and wrap
    const walker = document.createTreeWalker(previewEl, NodeFilter.SHOW_TEXT, null);
    const toTransform = [];
    while(walker.nextNode()){
      const node = walker.currentNode;
      if(node.nodeValue.includes('[[') && node.nodeValue.includes(']]')) toTransform.push(node);
    }
    toTransform.forEach(node => {
      const frag = document.createDocumentFragment();
      const parts = node.nodeValue.split(/(\[\[[^\]]+\]\])/g);
      parts.forEach(part => {
        if(/^\[\[[^\]]+\]\]$/.test(part)){
          const slug = part.slice(2,-2).trim();
            const a = document.createElement('a');
            a.href = '#'+slug;
            a.dataset.internalSlug = slug;
            a.textContent = slug;
            if(!slugToPath[slug]) {
              a.classList.add('missing-link');
              a.title = 'Click to create this note';
            }
            frag.appendChild(a);
        } else if(part){
          frag.appendChild(document.createTextNode(part));
        }
      });
      node.parentNode.replaceChild(frag, node);
    });
    // Handle normal markdown links already rendered as <a>
    previewEl.querySelectorAll('a').forEach(a => {
      a.addEventListener('click', async (e) => {
        const slug = a.dataset.internalSlug;
  if(slug){
          e.preventDefault();
          // Check if note exists
          const match = allNotesCache.includes(slug);
          if(!match){ 
            // Note doesn't exist - offer to create it
            log(`Creating missing note: ${slug}`);
            try {
              // Save current note first if dirty
              if(dirty && currentPath) {
                await window.api.saveNote(currentPath, editorEl.value);
                updateGlobalDirty(false);
                saveBtn.disabled = true;
              }
              
              // Create the new note
              const created = await window.api.createNote(slug);
              
              // Update linkStats from backend
              if(created.linkStats) {
                updateGlobalLinkStats(created.linkStats);
                log(`Created note: linkStats updated from backend`);
              }
              
              // Reload notes list to include the new note
              await loadNotes();
              
              // Open the newly created note
              if(created && created.path) {
                openNote(created.path);
              }
            } catch(err) {
              log('Error creating note: ' + err.message);
            }
            return; 
          }
          openNote(slugToPath[slug]);
          return;
        }
        const href = a.getAttribute('href');
        if(/^https?:\/\//i.test(href)){
          e.preventDefault();
          window.api.openExternal(href);
        } else if(href.startsWith('file:///')){
          // let default navigate open
        } else if(href.startsWith('data/attachments/')){
          e.preventDefault();
          window.api.openAttachment(href);
        }
      });
    });
  }

  async function fixAttachmentImages(){
    // Convert relative attachment paths to file:// URLs for proper display
    log('fixAttachmentImages: Starting image fix process');
    let images = previewEl.querySelectorAll('img');
    log(`Images found in preview: ${images.length}`);

    // Fallback: if no <img> tags but raw markdown image syntax exists, convert manually
    if (images.length === 0) {
      const htmlSample = previewEl.innerHTML.substring(0, 500);
      log('No <img> tags. Preview HTML sample:', htmlSample);
      const rawMarkdownPattern = /!\[[^\]]*\]\([^\)]+\)/;
      if (rawMarkdownPattern.test(previewEl.textContent)) {
        log('Raw image markdown detected in preview text. Applying fallback conversion.');
        // Walk text nodes and replace patterns with img elements
        const walker = document.createTreeWalker(previewEl, NodeFilter.SHOW_TEXT, null);
        const toProcess = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
            if (/!\[[^\]]*\]\([^\)]+\)/.test(node.nodeValue)) toProcess.push(node);
        }
        toProcess.forEach(node => {
          const frag = document.createDocumentFragment();
          const parts = node.nodeValue.split(/(!\[[^\]]*\]\([^\)]+\))/g);
          parts.forEach(part => {
            if (/^!\[[^\]]*\]\([^\)]+\)$/.test(part)) {
              const m = part.match(/^!\[([^\]]*)\]\(([^\)]+)\)$/);
              if (m) {
                const alt = m[1];
                const src = m[2];
                const img = document.createElement('img');
                img.alt = alt;
                img.src = src;
                img.style.maxWidth = '300px';
                img.style.display = 'block';
                img.style.margin = '8px 0';
                frag.appendChild(img);
              } else {
                frag.appendChild(document.createTextNode(part));
              }
            } else if (part) {
              frag.appendChild(document.createTextNode(part));
            }
          });
          node.parentNode.replaceChild(frag, node);
        });
        images = previewEl.querySelectorAll('img');
        log(`Fallback conversion complete. New image count: ${images.length}`);
      } else {
        log('No raw markdown image patterns found in preview text.');
      }
    }

    if (images.length === 0) return; // still nothing to do

    try {
      const workspacePath = await window.api.getWorkspacePath();
      log(`Workspace path: ${workspacePath}`);
      
      images.forEach((img, index) => {
        const src = img.getAttribute('src');
        log(`Image ${index + 1}: initial src="${src}"`);
        if (!src) return;

        // Only adjust if this is a relative attachment path
        if (src.startsWith('data/attachments/')) {
          const absolutePath = workspacePath.replace(/\\/g, '/') + '/' + src;
          const fileUrl = 'file:///' + absolutePath.replace(/\\/g, '/');
          log(`Converting relative path -> ${fileUrl}`);
          img.setAttribute('src', fileUrl);
        } else if (/^[A-Za-z]:\\|^[A-Za-z]:\//.test(src)) {
          // Absolute Windows path accidentally present without file:/// prefix
          const normalized = 'file:///' + src.replace(/\\/g, '/');
          log(`Normalizing bare absolute path to file URL: ${normalized}`);
          img.setAttribute('src', normalized);
        } else if (src.startsWith('file:/') && !src.startsWith('file:///')) {
          // Ensure triple slash
            const fixed = src.replace(/^file:\/+/, 'file:///');
            if (fixed !== src) {
              log(`Fixing malformed file URL: ${src} -> ${fixed}`);
              img.setAttribute('src', fixed);
            }
        } else {
          log(`Image ${index + 1} src does not need modification.`);
        }
      });
    } catch (err) {
      log(`Error fixing image paths: ${err.message}`);
    }
  }

  function handleLinkSuggestion(){
    if(!linkSuggestEl) return;
    const cursor = editorEl.selectionStart;
    const text = editorEl.value;
    if(!linkSuggestActive){
      // detect opening [[ just typed
      if(cursor >=2 && text.slice(cursor-2, cursor) === '[['){
        linkSuggestActive = true;
        linkTriggerPos = cursor-2;
        linkQuery='';
      } else return; // nothing to do
    }
    // If active, compute current query from trigger to cursor
    if(cursor < linkTriggerPos+2){ // user deleted before [[
      closeLinkSuggest();
      return;
    }
    const fragment = text.slice(linkTriggerPos+2, cursor);
    // termination conditions
    if(/\]|\n/.test(fragment)){ // user typed closing bracket or newline
      closeLinkSuggest();
      return;
    }
    linkQuery = fragment;
    const matches = allNotesCache
      .filter(s => !linkQuery || s.toLowerCase().includes(linkQuery.toLowerCase()))
      .sort((a,b)=>a.localeCompare(b))
      .slice(0,30);
    if(!matches.length){ closeLinkSuggest(); return; }
    renderLinkSuggest(matches, cursor);
  }

  function renderLinkSuggest(matches, cursor){
    const rect = textareaCaretPosition(editorEl, cursor);
    linkSuggestEl.innerHTML='';
    matches.forEach((m,i)=>{
      const item=document.createElement('div');
      item.textContent=m;
      item.style.padding='4px 6px';
      item.style.cursor='pointer';
      item.dataset.idx=i;
      item.onmouseenter=()=>highlightItem(i);
      item.onclick=()=>applyLinkSuggestion(m);
      linkSuggestEl.appendChild(item);
    });
    highlightItem(0);
    positionSuggest(rect);
    linkSuggestEl.style.display='block';
  }

  function highlightItem(i){
    [...linkSuggestEl.children].forEach((c,idx)=>{
      c.style.background = idx===i ? '#e6f0ff' : 'transparent';
    });
    linkSuggestEl.dataset.activeIndex = i;
  }

  function positionSuggest(caret){
    const editorRect = editorEl.getBoundingClientRect();
    const top = editorRect.top + caret.top + 18; // approximate line height
    const left = editorRect.left + caret.left + 10;
    linkSuggestEl.style.top = top + 'px';
    linkSuggestEl.style.left = left + 'px';
  }

  function applyLinkSuggestion(slug){
    const before = editorEl.value.slice(0, linkTriggerPos);
    const afterCursor = editorEl.selectionStart;
    const after = editorEl.value.slice(afterCursor);
    const insertion = `[[${slug}]]`;
    editorEl.value = before + insertion + after;
    const newPos = before.length + insertion.length;
    editorEl.selectionStart = editorEl.selectionEnd = newPos;
    closeLinkSuggest();
    renderPreview(); // async but no await needed for immediate UI
    dirty = true; saveBtn.disabled=false; scheduleAutosave();
  }

  function closeLinkSuggest(){
    linkSuggestActive=false; linkTriggerPos=-1; linkQuery='';
    if(linkSuggestEl){ linkSuggestEl.style.display='none'; linkSuggestEl.innerHTML=''; }
  }

  // Keyboard navigation for suggestion list
  editorEl.addEventListener('keydown', (e)=>{
    if(!linkSuggestActive || linkSuggestEl.style.display==='none') return;
    const max = linkSuggestEl.children.length;
    if(e.key==='ArrowDown'){ e.preventDefault(); let i=(+linkSuggestEl.dataset.activeIndex||0)+1; if(i>=max)i=0; highlightItem(i); }
    else if(e.key==='ArrowUp'){ e.preventDefault(); let i=(+linkSuggestEl.dataset.activeIndex||0)-1; if(i<0)i=max-1; highlightItem(i); }
    else if(e.key==='Enter'){ e.preventDefault(); const i=+linkSuggestEl.dataset.activeIndex||0; const slug=linkSuggestEl.children[i]?.textContent; if(slug) applyLinkSuggestion(slug); }
    else if(e.key==='Escape'){ e.preventDefault(); closeLinkSuggest(); }
  });

  // Utility: approximate caret pixel position in textarea
  function textareaCaretPosition(textarea, pos){
    const div = document.createElement('div');
    const style = window.getComputedStyle(textarea);
    for(const prop of ['fontFamily','fontSize','lineHeight','paddingTop','paddingRight','paddingBottom','paddingLeft','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','whiteSpace']){
      div.style[prop]=style[prop];
    }
    div.style.position='absolute';
    div.style.visibility='hidden';
    div.style.whiteSpace='pre-wrap';
    div.style.wordWrap='break-word';
    div.style.width=textarea.offsetWidth+'px';
    const before = textarea.value.slice(0,pos);
    const after = textarea.value.slice(pos);
    div.textContent = before;
    const span = document.createElement('span');
    span.textContent = after.length? after[0] : ' '; // placeholder
    div.appendChild(span);
    document.body.appendChild(div);
    const rect = span.getBoundingClientRect();
    const result = { top: rect.top - div.getBoundingClientRect().top + textarea.scrollTop, left: rect.left - div.getBoundingClientRect().left - textarea.scrollLeft };
    document.body.removeChild(div);
    return result;
  }

  // computeBacklinks removed (link graph persisted in main process)

  // escapeRegex no longer needed after refactor
});
// End of file
