import { EditorSelection, EditorState, Compartment, Prec } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { search, setSearchQuery, findNext, findPrevious, replaceNext, replaceAll, getSearchQuery, SearchQuery } from '@codemirror/search';
import { markdown } from '@codemirror/lang-markdown';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { syntaxHighlighting } from '@codemirror/language';
import { classHighlighter } from '@lezer/highlight';
import mermaid from '../node_modules/mermaid/dist/mermaid.esm.min.mjs';
import { createSecondaryWorkspace } from './secondaryWorkspace.js';
import { openAiDialog } from './openAiDialog.js';

// Renderer script (browser-only). Runs under contextIsolation with preload exposing window.api.
// Open DevTools (Ctrl+Shift+I) if the debug bar doesn't update.

window.addEventListener('DOMContentLoaded', () => {
  function askOpenAi() {
    if (!currentPath || editorEl.disabled) return;
    openAiDialog({ api: window.api,
      snapshot: { path: currentPath, collection: currentCollectionKey, text: editorEl.value,
        start: editorEl.selectionStart, end: editorEl.selectionEnd },
      insert: (source, position, response) => {
        if (currentPath !== source.path || currentCollectionKey !== source.collection || editorEl.value !== source.text || editorEl.disabled) {
          throw new Error('The note has changed. Copy the response or reopen Ask OpenAI before inserting.');
        }
        const text = `\n\n${response}\n\n`;
        codeMirrorView.dispatch({ changes: { from: position, insert: text },
          selection: { anchor: position + text.length }, scrollIntoView: true, userEvent: 'input' });
        editorEl.focus();
      }
    });
  }
  document.getElementById('askOpenAiBtn').addEventListener('click', askOpenAi);
  const {
    buildPreviewLineAnchors: collectPreviewLineAnchors,
    getBottomVisiblePreviewSourceLine: getBottomVisiblePreviewSourceLineForRoot,
    findPreviewAnchorForLine: matchPreviewAnchorForLine,
    findPreviewHighlightAnchorsForLine: matchPreviewHighlightAnchorsForLine,
    getTopVisiblePreviewSourceLine: getVisiblePreviewSourceLine,
    isPreviewSourceLineVisible
  } = window.previewScrollSync || {};
  const { createTrackedRevision } = window.trackedRevision || {};
  const {
    collectFindMatches,
    resolveActiveFindIndex,
    resolveFindStepFocusElement
  } = window.findInNote || {};
  const { resolveLinkSuggestPlacement } = window.linkSuggestPosition || {};
  const { encodeImagePath, assessMarkdownRender, createLatestRenderScheduler, withTimeout } = window.renderSecurity || {};

  if (!collectPreviewLineAnchors || !getBottomVisiblePreviewSourceLineForRoot || !matchPreviewAnchorForLine || !matchPreviewHighlightAnchorsForLine || !getVisiblePreviewSourceLine || !isPreviewSourceLineVisible || !createTrackedRevision || !collectFindMatches || !resolveActiveFindIndex || !resolveFindStepFocusElement || !resolveLinkSuggestPlacement || !assessMarkdownRender || !createLatestRenderScheduler || !withTimeout) {
    console.error('RENDERER: Preview sync helpers are unavailable');
    return;
  }

  // TEST: Immediate logging to verify logging system works
  console.log('RENDERER: DOMContentLoaded event fired');
  console.log('RENDERER: window.api available:', !!window.api);
  mermaid.initialize({
    startOnLoad: false,
    suppressErrorRendering: true,
    securityLevel: 'strict',
    theme: 'default'
  });
  
  const debugArea = document.getElementById('debugArea');
  const debugLines = document.getElementById('debugLines');
  const scrollMetricsEl = document.getElementById('scrollMetrics');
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
  console.log('RENDERER: window.api.highlightCode available:', !!(window.api && window.api.highlightCode));
  
  // Direct test of logging API
  if (window.api && window.api.logMessage) {
    window.api.logMessage('log', 'RENDERER: Direct API test - this should appear in logs');
  } else {
    console.log('RENDERER: ERROR - API not available for logging');
  }

  if (window.api && window.api.highlightCode) {
    try {
      const sampleHighlight = window.api.highlightCode('public class Test {}', 'csharp');
      console.log('RENDERER: highlightCode sample result:', JSON.stringify(sampleHighlight));
    } catch (error) {
      console.log('RENDERER: highlightCode sample error:', error.message);
    }
  }
  
  log('RENDERER: Direct log function test');

  const noteListEl = document.getElementById('noteList');
  const sidebarEl = document.getElementById('sidebar');
  const sidebarCollapseBtn = document.getElementById('sidebarCollapseBtn');
  const sidebarRestoreBtn = document.getElementById('sidebarRestoreBtn');
  const editorEl = document.getElementById('editor');
  const previewEl = document.getElementById('preview');
  const editorPaneEl = document.getElementById('editorPane');
  const openSearchBtn = document.getElementById('openSearchBtn');
  const openNewNoteBtn = document.getElementById('openNewNoteBtn');
  function getCommandControl(id) {
    const element = document.getElementById(id);
    if (element) return element;
    return {
      disabled: false,
      onclick: null,
      click() {
        if (!this.disabled && typeof this.onclick === 'function') this.onclick();
      }
    };
  }
  const saveBtn = getCommandControl('saveBtn');
  const historyBtn = document.getElementById('historyBtn');
  const renameBtn = getCommandControl('renameBtn');
  const deleteBtn = getCommandControl('deleteBtn');
  const attachBtn = getCommandControl('attachBtn');
  const noteStateIndicator = document.getElementById('noteStateIndicator');
  const toggleWrapBtn = document.getElementById('toggleWrapBtn');
  const toggleLineNumbersBtn = document.getElementById('toggleLineNumbersBtn');
  const filePicker = document.getElementById('filePicker');
  const autosaveStatus = document.getElementById('autosaveStatus');
  const noteTitleEl = document.getElementById('noteTitle');
  const attachmentsEl = document.getElementById('attachments');
  const linkSuggestEl = document.getElementById('linkSuggest');
  const backlinksBody = document.getElementById('backlinks-body');
  const editorCtxMenu = document.getElementById('editorCtxMenu');
  const findBar = document.getElementById('findBar');
  const findInput = document.getElementById('findInput');
  const replaceInput = document.getElementById('replaceInput');
  const findStatus = document.getElementById('findStatus');
  const findPrevBtn = document.getElementById('findPrevBtn');
  const findNextBtn = document.getElementById('findNextBtn');
  const replaceBtn = document.getElementById('replaceBtn');
  const replaceAllBtn = document.getElementById('replaceAllBtn');
  const findCloseBtn = document.getElementById('findCloseBtn');
  const searchModal = document.getElementById('searchModal');
  const savedSearchSelect = document.getElementById('savedSearchSelect');
  const savedSearchForm = document.getElementById('savedSearchForm');
  const savedSearchName = document.getElementById('savedSearchName');
  const savedSearchQuery = document.getElementById('savedSearchQuery');
  const savedSearchFeedback = document.getElementById('savedSearchFeedback');
  const savedSearchStore = new window.SavedSearchStore(window.localStorage);
  const workspaceStore = new window.WorkspaceStore(window.localStorage);
  const webCaptureModal = document.getElementById('webCaptureModal');
  const webCaptureForm = document.getElementById('webCaptureForm');
  let webCaptureCollection = null;
  let webCaptureBusy = false;
  function showPdfIndexStatus() {
    if (document.getElementById('pdfIndexStatus')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'pdfIndexStatus';
    dialog.setAttribute('aria-label', 'Attachment Indexing Status');
    dialog.style.cssText = 'width:min(700px,80vw);max-height:75vh;overflow:auto;padding:24px;color:var(--text-color, #222);';
    const heading = document.createElement('h2');
    heading.textContent = 'Attachment Indexing Status';
    const description = document.createElement('p');
    description.textContent = 'PDF and image attachments are indexed in the background. Recognize scanned PDFs to search their visual text.';
    const list = document.createElement('div');
    list.id = 'pdfIndexStatusList';
    list.setAttribute('aria-live', 'polite');
    const retry = document.createElement('button');
    retry.textContent = 'Retry Failed Attachments';
    const recognize = document.createElement('button');
    recognize.textContent = 'Recognize Scanned PDFs';
    const close = document.createElement('button');
    close.textContent = 'Close';
    dialog.append(heading, description, list, recognize, retry, close);
    let pending = false;
    const refresh = async () => {
      if (pending || !dialog.isConnected) return;
      pending = true;
      try {
        const entries = await window.api.getPdfIndexStatus();
        if (!dialog.isConnected) return;
        list.replaceChildren();
        if (!entries.length) list.textContent = 'No searchable PDF or image attachments in this collection.';
        for (const entry of entries) {
          const row = document.createElement('p');
          const labels = { ready: 'Searchable', processing: 'Processing', 'needs-ocr': 'Needs OCR', 'no-text': 'No text recognized', error: 'Failed' };
          const progress = entry.status === 'processing' && entry.progress;
          const detail = progress ? (progress.page ? `, page ${progress.page} of ${progress.total}` : `, ${progress.stage} ${progress.percent}%`) : '';
          row.textContent = `${entry.name} — ${labels[entry.status] || entry.status}${detail}${entry.error ? `: ${entry.error}` : ''}`;
          const source = document.createElement('small');
          source.textContent = ` (${entry.notePath})`;
          row.append(source);
          list.append(row);
        }
        retry.disabled = !entries.some(entry => entry.status === 'error');
      } catch (error) { list.textContent = error.message; }
      finally { pending = false; }
    };
    retry.addEventListener('click', async () => {
      retry.disabled = true;
      try { await window.api.retryPdfIndexing(); await refresh(); }
      catch (error) { list.textContent = error.message; }
    });
    recognize.addEventListener('click', async () => {
      recognize.disabled = true;
      try { await window.api.recognizePdfScans(); await refresh(); }
      catch (error) { list.textContent = error.message; }
      finally { recognize.disabled = false; }
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('keydown', event => event.stopPropagation());
    document.body.append(dialog);
    dialog.showModal();
    const timer = setInterval(() => { void refresh(); }, 1000);
    dialog.addEventListener('close', () => { clearInterval(timer); dialog.remove(); }, { once: true });
    void refresh();
  }

  function showWebCapture() {
    webCaptureCollection = currentCollectionKey;
    document.getElementById('webCaptureStatus').textContent = '';
    webCaptureModal.style.display = 'block';
    document.getElementById('webCaptureTitle').focus();
  }
  document.getElementById('webCaptureCancel').addEventListener('click', () => {
    if (!webCaptureBusy) webCaptureModal.style.display = 'none';
  });
  window.addEventListener('keydown', event => {
    if (webCaptureModal.style.display !== 'block') return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!webCaptureBusy) webCaptureModal.style.display = 'none';
    } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      webCaptureForm.requestSubmit();
    }
    if (event.key === 'Escape' || event.ctrlKey || event.metaKey) event.stopPropagation();
  }, true);
  webCaptureForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (webCaptureBusy) return;
    webCaptureBusy = true;
    const status = document.getElementById('webCaptureStatus');
    const controls = Array.from(webCaptureForm.querySelectorAll('input, textarea, button'));
    controls.forEach(control => { control.disabled = true; });
    try {
      if (webCaptureCollection !== currentCollectionKey) throw new Error('Collection changed. Reopen capture in the intended collection; your excerpt is retained.');
      if (!await persistDirtyEditorStateBeforeNavigation(null)) throw new Error('Resolve the open note save conflict first. Your excerpt is retained.');
      const result = await window.api.captureWebExcerpt({ collection: webCaptureCollection,
        title: document.getElementById('webCaptureTitle').value,
        url: document.getElementById('webCaptureUrl').value,
        content: document.getElementById('webCaptureContent').value });
      webCaptureModal.style.display = 'none';
      webCaptureForm.reset();
      if (webCaptureCollection === currentCollectionKey) await loadNotes({ preferredPath: result.path, focusEditor: true });
    } catch (error) { status.textContent = error.message; }
    finally { webCaptureBusy = false; controls.forEach(control => { control.disabled = false; }); }
  });
  document.getElementById('webCaptureLoad').addEventListener('click', async () => {
    if (webCaptureBusy) return;
    webCaptureBusy = true;
    const controls = Array.from(webCaptureForm.querySelectorAll('input, textarea, button'));
    const status = document.getElementById('webCaptureStatus');
    controls.forEach(control => { control.disabled = true; });
    status.textContent = 'Loading page…';
    try {
      const page = await window.api.fetchWebPage(document.getElementById('webCaptureUrl').value);
      const converted = window.webPageMarkdown(page.html, page.url, document);
      document.getElementById('webCaptureContent').value = converted.content;
      document.getElementById('webCaptureUrl').value = page.url;
      const title = document.getElementById('webCaptureTitle');
      if (!title.value.trim()) title.value = converted.title;
      status.textContent = 'Page converted. Review and edit the Markdown before creating the note. Images remain source URLs.';
    } catch (error) { status.textContent = error.message; }
    finally { webCaptureBusy = false; controls.forEach(control => { control.disabled = false; }); }
  });
  let positionCollection = null;
  const secondaryPositions = new window.WorkspaceStore(window.localStorage);
  secondaryPositions.key = 'notesAtWork.secondaryPositions.v1';
  const secondaryWorkspace = createSecondaryWorkspace({ getCollection: () => currentCollectionKey,
    getPrimaryPath: () => currentPath, positions: secondaryPositions, report: message => log(message) });

  function rememberEditorPosition() {
    if (!currentPath || !positionCollection) return;
    try { workspaceStore.save(positionCollection, currentPath, captureEditorSelectionState()); }
    catch (error) { log(error.message); }
  }
  let editingSavedSearchId = null;
  let savedSearchFormCollection = null;
  let savedSearchFormRevision = 0;
  const globalSearchInput = document.getElementById('globalSearchInput');
  const globalSearchResults = document.getElementById('globalSearchResults');
  const commandPaletteModal = document.getElementById('commandPaletteModal');
  const commandPaletteInput = document.getElementById('commandPaletteInput');
  const commandPaletteResults = document.getElementById('commandPaletteResults');
  const newNoteModal = document.getElementById('newNoteModal');
  const newNoteInput = document.getElementById('newNoteInput');
  const newNoteConfirmBtn = document.getElementById('newNoteConfirmBtn');
  const newNoteCancelBtn = document.getElementById('newNoteCancelBtn');
  const diagnosticsModal = document.getElementById('diagnosticsModal');
  const diagnosticsCollection = document.getElementById('diagnosticsCollection');
  const diagnosticsContent = document.getElementById('diagnosticsContent');
  const diagnosticsFeedback = document.getElementById('diagnosticsFeedback');
  const diagnosticsRefreshBtn = document.getElementById('diagnosticsRefreshBtn');
  const diagnosticsRebuildBtn = document.getElementById('diagnosticsRebuildBtn');
  const diagnosticsCloseBtn = document.getElementById('diagnosticsCloseBtn');
  const mcpConfigModal = document.getElementById('mcpConfigModal');
  const mcpConfigSubtitle = document.getElementById('mcpConfigSubtitle');
  const mcpConfigCode = document.getElementById('mcpConfigCode');
  const mcpConfigFeedback = document.getElementById('mcpConfigFeedback');
  const mcpConfigCopyBtn = document.getElementById('mcpConfigCopyBtn');
  const mcpConfigCloseBtn = document.getElementById('mcpConfigCloseBtn');
  const mcpConfigNewTokenBtn = document.getElementById('mcpConfigNewTokenBtn');
  const historyModal = document.getElementById('historyModal');
  const historyModalSubtitle = document.getElementById('historyModalSubtitle');
  const historyListEl = document.getElementById('historyList');
  const historyPreviewMetaEl = document.getElementById('historyPreviewMeta');
  const historyPreviewContentEl = document.getElementById('historyPreviewContent');
  const historyFeedbackEl = document.getElementById('historyFeedback');
  const historyActionFeedbackEl = document.getElementById('historyActionFeedback');
  const historyRefreshBtn = document.getElementById('historyRefreshBtn');
  const historyRestoreBtn = document.getElementById('historyRestoreBtn');
  const historyCloseBtn = document.getElementById('historyCloseBtn');
  const deletedNotesModal = document.getElementById('deletedNotesModal');
  const deletedNotesListEl = document.getElementById('deletedNotesList');
  const deletedNotesPreviewMetaEl = document.getElementById('deletedNotesPreviewMeta');
  const deletedNotesPreviewContentEl = document.getElementById('deletedNotesPreviewContent');
  const deletedNotesFeedbackEl = document.getElementById('deletedNotesFeedback');
  const deletedNotesActionFeedbackEl = document.getElementById('deletedNotesActionFeedback');
  const deletedNotesRefreshBtn = document.getElementById('deletedNotesRefreshBtn');
  const deletedNotesCleanupBtn = document.getElementById('deletedNotesCleanupBtn');
  const deletedNotesRestoreBtn = document.getElementById('deletedNotesRestoreBtn');
  const deletedNotesCloseBtn = document.getElementById('deletedNotesCloseBtn');
  const markdownReferenceBtn = document.getElementById('markdownReferenceBtn');
  const markdownReferenceModal = document.getElementById('markdownReferenceModal');
  const markdownReferenceContent = document.getElementById('markdownReferenceContent');
  const markdownReferenceCloseBtn = document.getElementById('markdownReferenceCloseBtn');
  const markdownDropModal = document.getElementById('markdownDropModal');
  const markdownDropSubtitle = document.getElementById('markdownDropSubtitle');
  const markdownDropSummary = document.getElementById('markdownDropSummary');
  const markdownDropCreateBtn = document.getElementById('markdownDropCreateBtn');
  const markdownDropCreateOpenBtn = document.getElementById('markdownDropCreateOpenBtn');
  const markdownDropInsertBtn = document.getElementById('markdownDropInsertBtn');
  const markdownDropCancelBtn = document.getElementById('markdownDropCancelBtn');
  const conflictModal = document.getElementById('conflictModal');
  const conflictModalTitleEl = document.getElementById('conflictModalTitle');
  const conflictModalSubtitleEl = document.getElementById('conflictModalSubtitle');
  const conflictSummaryEl = document.getElementById('conflictSummary');
  const conflictFeedbackEl = document.getElementById('conflictFeedback');
  const conflictActionFeedbackEl = document.getElementById('conflictActionFeedback');
  const conflictEditorMetaEl = document.getElementById('conflictEditorMeta');
  const conflictEditorContentEl = document.getElementById('conflictEditorContent');
  const conflictDiskMetaEl = document.getElementById('conflictDiskMeta');
  const conflictDiskContentEl = document.getElementById('conflictDiskContent');
  const conflictBaseMetaEl = document.getElementById('conflictBaseMeta');
  const conflictBaseContentEl = document.getElementById('conflictBaseContent');
  const conflictContinueBtn = document.getElementById('conflictContinueBtn');
  const conflictOpenHistoryBtn = document.getElementById('conflictOpenHistoryBtn');
  const conflictKeepMineBtn = document.getElementById('conflictKeepMineBtn');
  const conflictReloadDiskBtn = document.getElementById('conflictReloadDiskBtn');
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
  const noteNavigationTrail = [];
  const MAX_NOTE_NAVIGATION_TRAIL = 100;
  const stateRevisionController = createTrackedRevision();
  let openRevision = 0;
  let previewRenderSequence = 0;
  let currentVirtualNote = null;
  let currentNoteFreshness = null;
  let currentNoteBaseSnapshot = null;
  let inFlightSaveRequest = null;
  let pendingExternalChange = null;
  let saveConflictState = null;
  let notesCache = [];
  let globalSearchItems = [];
  let globalSearchActiveIndex = 0;
  let globalSearchRequestId = 0;
  let commandPaletteItems = [];
  let commandPaletteActiveIndex = 0;
  let commandPaletteMode = 'commands';
  let templatePaletteNotes = [];
  let pendingMissingLinkCreations = new Set();
  let diagnosticsBusy = false;
  let noteHistoryItems = [];
  let noteHistorySelectedRevisionId = null;
  let noteHistorySelectedRevision = null;
  let noteHistoryRequestId = 0;
  let noteHistoryBusy = false;
  let deletedNoteItems = [];
  let deletedNoteSelectedPath = null;
  let deletedNoteSelectedRevision = null;
  let deletedNotesRequestId = 0;
  let deletedNotesBusy = false;
  let conflictRecoveryContext = null;
  let conflictRecoveryRequestId = 0;
  let conflictRecoveryBusy = false;
  let markdownDropDecisionCleanup = null;
  let findMatches = [];
  let activeFindIndex = -1;
  let replaceMode = false;
  let currentCollectionKey = '__default_collection__';
  let currentIndexHealth = {
    phase: 'idle',
    busy: false,
    label: 'Index ready',
    message: 'Index ready',
    progress: null
  };
  let paneMode = 'dual';
  let latestDiagnosticsData = null;
  let attachmentsOpen = false;
  const RECENT_VIEWS_STORAGE_KEY = 'notesAtWorkRecentViewsByCollection';
  const PINNED_NOTES_STORAGE_KEY = 'notesAtWorkPinnedNotesByCollection';
  const EDITOR_WRAP_STORAGE_KEY = 'notesAtWorkEditorWrapByCollection';
  const EDITOR_LINE_NUMBERS_STORAGE_KEY = 'notesAtWorkEditorLineNumbersByCollection';
  const SIDEBAR_COLLAPSED_STORAGE_KEY = 'notesAtWorkSidebarCollapsedByCollection';
  const TRACE_MODE = false;
  const MARKDOWN_REFERENCE_SECTIONS = [
    {
      title: 'Navigation and Commands',
      description: 'Use Navigate for Home, Incomplete Tasks, Search Notes (Ctrl+K), and the Command Palette (Ctrl+P). View controls the sidebar, word wrap, line numbers, and editor/preview panes.',
      example: 'Navigate > Command Palette...\nView > Note Panes > Editor and Preview'
    },
    {
      title: 'Collections and Note Recovery',
      description: 'Collection creates, opens, and imports collections and starts or stops the localhost MCP server. Collection also moves notes between collections and restores Deleted Notes. Note > Note History restores earlier revisions. Help > Diagnostics inspects index health.',
      example: 'Note > Note History\nCollection > Deleted Notes\nCollection > Start / Stop MCP Server'
    },
    {
      title: 'Basic Formatting',
      description: 'Common Markdown formatting supported in the editor and preview.',
      example: '# Heading 1\n## Heading 2\n\n**bold**\n*italic*\n~~strikethrough~~\n`inline code`'
    },
    {
      title: 'Blocks',
      description: 'Lists, blockquotes, rules, and fenced code blocks render in preview.',
      example: '> blockquote\n\n- bullet\n1. numbered\n\n---\n\n```js\nconsole.log(\"hello\");\n```'
    },
    {
      title: 'Wiki Links',
      description: 'App-specific links connect notes, power backlinks, and can create missing notes.',
      example: '[[note-slug]]\n[[Some Note Title]]'
    },
    {
      title: 'Links And Attachments',
      description: 'URLs autolink. Attached images display inline when inserted with relative attachment paths.',
      example: '[label](https://example.com)\n![alt text](data/attachments/note-slug/image.png)'
    },
    {
      title: 'Task Lists',
      description: 'Preview checkboxes are clickable and update the underlying Markdown.',
      example: '- [ ] open item\n- [x] done item'
    },
    {
      title: 'Tables',
      description: 'Pipe tables render in preview.',
      example: '| Name | Value |\n| --- | --- |\n| A | 1 |'
    },
    {
      title: 'Mermaid Diagrams',
      description: 'Mermaid fenced blocks render as diagrams in preview.',
      example: '```mermaid\nflowchart TD\n  A[Write Markdown] --> B[Preview]\n```'
    },
    {
      title: 'Limitations',
      description: 'Raw HTML, footnotes, definition lists, math, and callouts are not intentionally supported.',
      example: '<span>renders as text, not HTML</span>\n\nUse a blank line for a new paragraph.'
    }
  ];
  const scrollSyncState = {
    pending: null,
    frameRequested: false,
    suppressEditor: false,
    suppressPreview: false,
    previewLineAnchors: []
  };
  // Expose some globals for UI automation
  window.linkStats = linkStats;
  window.currentPath = null;
  window.slugToPath = {};
  window.dirty = false;
  window.pendingExternalChange = null;
  window.saveConflict = null;
  window.editorBridge = null;
  window.__conflictModalOpen = false;
  window.__noteHistoryModalOpen = false;

  const editorWrapCompartment = new Compartment();
  const editorLineNumbersCompartment = new Compartment();
  const editorEditableCompartment = new Compartment();
  const markdownCodeLanguages = {
    html: html(),
    css: css(),
    js: javascript(),
    javascript: javascript(),
    jsx: javascript({ jsx: true }),
    ts: javascript({ typescript: true }),
    tsx: javascript({ typescript: true, jsx: true })
  };
  let codeMirrorView = null;
  let suppressEditorInputEvents = 0;
  let pendingEditorAlignmentLogReason = '';
  let pendingEditorAlignmentLogHandle = 0;
  let currentEditorEditedAt = null;
  let pendingEditorSelectionSyncMode = null;
  let pendingEditorSelectionSyncModeExpiresAt = 0;
  let suppressNextEditorScrollSyncCount = 0;
  let pendingExplicitPreviewScrollPlan = false;
  let pendingPreviewSelectedLineSyncSourceLine = null;
  let pendingPreviewSelectedLineSyncHandle = 0;
  let pendingPreviewViewportSyncHandle = 0;
  let activePreviewHighlightLine = null;
  let pendingPreviewHighlightLine = null;
  let pendingPreviewHighlightHandle = 0;
  let activePreviewHighlightElements = [];
  let activePreviewHighlightBars = [];
  let scrollDecisionSequence = 0;
  let lastScrollDecisionLabel = 'idle';
  const scrollDecisionTrace = [];
  const SCROLL_DECISION_TRACE_LIMIT = 250;
  window.__scrollDecisionDebugEnabled = true;
  window.__scrollDecisionTrace = scrollDecisionTrace;
  window.__getScrollDecisionTrace = () => scrollDecisionTrace.slice();
  window.__clearScrollDecisionTrace = () => {
    scrollDecisionTrace.length = 0;
    scrollDecisionSequence = 0;
    lastScrollDecisionLabel = 'cleared';
  };

  function updateCurrentEditorEditedAt(isoValue) {
    currentEditorEditedAt = isoValue || null;
    window.currentEditorEditedAt = currentEditorEditedAt;
  }

  function isEditorFocused() {
    return !!(codeMirrorView && codeMirrorView.hasFocus);
  }

  function roundMetric(value) {
    if (!Number.isFinite(value)) return null;
    return Math.round(value * 100) / 100;
  }

  function collectEditorAlignmentMetrics() {
    if (!codeMirrorView) return null;
    const editorRoot = codeMirrorView.dom;
    const scrollDOM = codeMirrorView.scrollDOM;
    const content = editorRoot.querySelector('.cm-content');
    const gutters = editorRoot.querySelector('.cm-gutters');
    const firstLine = editorRoot.querySelector('.cm-line');
    const firstLineNumber = editorRoot.querySelector('.cm-lineNumbers .cm-gutterElement');
    if (!scrollDOM || !content) return null;

    const scrollRect = scrollDOM.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const guttersRect = gutters ? gutters.getBoundingClientRect() : null;
    const firstLineRect = firstLine ? firstLine.getBoundingClientRect() : null;
    const firstLineNumberRect = firstLineNumber ? firstLineNumber.getBoundingClientRect() : null;
    const contentStyle = window.getComputedStyle(content);
    const gutterStyle = firstLineNumber ? window.getComputedStyle(firstLineNumber) : null;

    return {
      wrapEnabled: isEditorWrapEnabled(),
      lineNumbersEnabled: isEditorLineNumbersEnabled(),
      scrollTop: roundMetric(scrollDOM.scrollTop),
      contentTopFromScroller: roundMetric(contentRect.top - scrollRect.top),
      guttersTopFromScroller: roundMetric(guttersRect ? guttersRect.top - scrollRect.top : NaN),
      firstLineTopFromScroller: roundMetric(firstLineRect ? firstLineRect.top - scrollRect.top : NaN),
      firstNumberTopFromScroller: roundMetric(firstLineNumberRect ? firstLineNumberRect.top - scrollRect.top : NaN),
      firstLineToNumberDelta: roundMetric(
        firstLineRect && firstLineNumberRect ? firstLineNumberRect.top - firstLineRect.top : NaN
      ),
      contentLineHeight: contentStyle.lineHeight,
      gutterLineHeight: gutterStyle ? gutterStyle.lineHeight : null,
      contentPaddingTop: contentStyle.paddingTop,
      lineNumberOffset: editorEl ? window.getComputedStyle(editorEl).getPropertyValue('--line-number-offset').trim() : null,
      gutterCount: gutters ? gutters.children.length : 0,
      firstNumberText: firstLineNumber ? firstLineNumber.textContent : null
    };
  }

  function logEditorAlignment(reason) {
    const metrics = collectEditorAlignmentMetrics();
    if (!metrics) return;
    console.log(`RENDERER: Editor alignment [${reason}] ${JSON.stringify(metrics)}`);
  }

  function scheduleEditorAlignmentLog(reason) {
    pendingEditorAlignmentLogReason = reason || pendingEditorAlignmentLogReason || 'unspecified';
    if (pendingEditorAlignmentLogHandle) return;
    pendingEditorAlignmentLogHandle = requestAnimationFrame(() => {
      pendingEditorAlignmentLogHandle = requestAnimationFrame(() => {
        const nextReason = pendingEditorAlignmentLogReason || 'unspecified';
        pendingEditorAlignmentLogHandle = 0;
        pendingEditorAlignmentLogReason = '';
        logEditorAlignment(nextReason);
      });
    });
  }

  function handleEditorKeyDownEvent(e) {
    const key = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    const code = typeof e.code === 'string' ? e.code : '';
    const hasPrimaryModifier = e.ctrlKey || e.metaKey;
    if (hasPrimaryModifier && !e.altKey && (key === 'b' || code === 'KeyB')) {
      e.preventDefault();
      doBold();
      return true;
    }
    if (hasPrimaryModifier && !e.altKey && (key === 'i' || code === 'KeyI')) {
      e.preventDefault();
      doItalic();
      return true;
    }
    if (hasPrimaryModifier && e.shiftKey && !e.altKey && (key === 'l' || code === 'KeyL')) {
      e.preventDefault();
      doCheckbox();
      return true;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      adjustSelectedLineIndent(e.ctrlKey || e.metaKey || e.shiftKey);
      return true;
    }
    if (!linkSuggestActive || !linkSuggestEl || linkSuggestEl.style.display === 'none') {
      setPendingEditorSelectionSyncMode(resolveEditorSelectionSyncModeFromKeydown(e));
      return false;
    }
    const max = linkSuggestEl.children.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      let i = (+linkSuggestEl.dataset.activeIndex || 0) + 1;
      if (i >= max) i = 0;
      highlightItem(i);
      return true;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      let i = (+linkSuggestEl.dataset.activeIndex || 0) - 1;
      if (i < 0) i = max - 1;
      highlightItem(i);
      return true;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const i = +linkSuggestEl.dataset.activeIndex || 0;
      const slug = linkSuggestEl.children[i]?.textContent;
      if (slug) applyLinkSuggestion(slug);
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      closeLinkSuggest();
      return true;
    }

    setPendingEditorSelectionSyncMode(resolveEditorSelectionSyncModeFromKeydown(e));
    return false;
  }

  function resolveEditorSelectionSyncModeFromKeydown(event) {
    if (!event || event.defaultPrevented) return null;

    const key = typeof event.key === 'string' ? event.key : '';
    const hasPrimaryModifier = event.ctrlKey || event.metaKey;

    if (key === 'PageUp' || key === 'PageDown') {
      return 'scroll';
    }

    if ((key === 'Home' || key === 'End') && hasPrimaryModifier) {
      return 'scroll';
    }

    if (
      key === 'ArrowUp' ||
      key === 'ArrowDown' ||
      key === 'ArrowLeft' ||
      key === 'ArrowRight' ||
      ((key === 'Home' || key === 'End') && !hasPrimaryModifier)
    ) {
      return 'caret';
    }

    return null;
  }

  function setPendingEditorSelectionSyncMode(mode) {
    pendingEditorSelectionSyncMode = mode;
    pendingEditorSelectionSyncModeExpiresAt = mode ? performance.now() + 180 : 0;
  }

  function captureEditorSelectionSyncModeFromKeydown(event) {
    if (!event || event.defaultPrevented) return;
    if (!editorPaneEl || !editorPaneEl.contains(event.target)) return;
    setPendingEditorSelectionSyncMode(resolveEditorSelectionSyncModeFromKeydown(event));
  }

  function getPendingEditorSelectionSyncMode() {
    if (!pendingEditorSelectionSyncMode) return null;
    if (pendingEditorSelectionSyncModeExpiresAt > performance.now()) {
      return pendingEditorSelectionSyncMode;
    }
    pendingEditorSelectionSyncMode = null;
    pendingEditorSelectionSyncModeExpiresAt = 0;
    return null;
  }

  function runActiveLinkSuggestion() {
    if (!linkSuggestActive || !linkSuggestEl || linkSuggestEl.style.display === 'none') return false;
    const i = +linkSuggestEl.dataset.activeIndex || 0;
    const slug = linkSuggestEl.children[i]?.textContent;
    if (!slug) return false;
    applyLinkSuggestion(slug);
    return true;
  }

  const linkSuggestionKeymap = [
    {
      key: 'ArrowDown',
      run() {
        if (!linkSuggestActive || !linkSuggestEl || linkSuggestEl.style.display === 'none') return false;
        const max = linkSuggestEl.children.length;
        if (!max) return false;
        let i = (+linkSuggestEl.dataset.activeIndex || 0) + 1;
        if (i >= max) i = 0;
        highlightItem(i);
        return true;
      }
    },
    {
      key: 'ArrowUp',
      run() {
        if (!linkSuggestActive || !linkSuggestEl || linkSuggestEl.style.display === 'none') return false;
        const max = linkSuggestEl.children.length;
        if (!max) return false;
        let i = (+linkSuggestEl.dataset.activeIndex || 0) - 1;
        if (i < 0) i = max - 1;
        highlightItem(i);
        return true;
      }
    },
    {
      key: 'Enter',
      run() {
        return runActiveLinkSuggestion();
      }
    },
    {
      key: 'Tab',
      run() {
        return runActiveLinkSuggestion();
      }
    },
    {
      key: 'Escape',
      run() {
        if (!linkSuggestActive || !linkSuggestEl || linkSuggestEl.style.display === 'none') return false;
        closeLinkSuggest();
        return true;
      }
    }
  ];

  const editorFormattingKeymap = [
    {
      key: 'Mod-b',
      run() {
        doBold();
        return true;
      }
    },
    {
      key: 'Mod-i',
      run() {
        doItalic();
        return true;
      }
    },
    {
      key: 'Mod-Shift-l',
      run() {
        doCheckbox();
        return true;
      }
    }
  ];

  function createEditorBridge(hostEl) {
    function buildEditorState(doc = '', options = {}) {
      const editable = options.editable ?? (!codeMirrorView || codeMirrorView.state.facet(EditorView.editable) !== false);
      const wrapEnabled = options.wrapEnabled ?? isEditorWrapEnabled();
      const lineNumbersEnabled = options.lineNumbersEnabled ?? isEditorLineNumbersEnabled();
      const selection = options.selection || { anchor: 0, head: 0 };

      return EditorState.create({
        doc,
        selection,
        extensions: [
          Prec.high(keymap.of(linkSuggestionKeymap)),
          Prec.high(keymap.of(editorFormattingKeymap)),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          history(),
          drawSelection(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          search({ top: false }),
          markdown({
            codeLanguages: (info) => markdownCodeLanguages[info.toLowerCase()]?.language ?? null
          }),
          syntaxHighlighting(classHighlighter),
          editorWrapCompartment.of(wrapEnabled ? EditorView.lineWrapping : []),
          editorLineNumbersCompartment.of(lineNumbersEnabled ? [lineNumbers()] : []),
          editorEditableCompartment.of(EditorView.editable.of(editable)),
          EditorView.theme({
            '&': { height: '100%' },
            '.cm-scroller': { overflow: 'auto' }
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && suppressEditorInputEvents === 0) {
              const inputEvent = new Event('input', { bubbles: true });
              inputEvent.codemirrorSynthetic = true;
              hostEl.dispatchEvent(inputEvent);
            }
            if (update.docChanged || update.selectionSet) {
              const sourceLine = update.state.doc.lineAt(update.state.selection.main.head).number;
              if (linkSuggestActive) {
                handleLinkSuggestion();
              }
              const selectionSyncMode = getPendingEditorSelectionSyncMode();
              if (update.selectionSet && selectionSyncMode === 'caret') {
                schedulePreviewSelectedLineSync(sourceLine);
              } else {
                schedulePreviewActiveLineHighlight(sourceLine);
                if (update.selectionSet && selectionSyncMode === 'scroll') {
                  schedulePreviewViewportSync('selection-scroll-mode');
                }
              }
            }
          }),
          EditorView.domEventHandlers({
            click: (event) => {
              hostEl.dispatchEvent(new MouseEvent('click', {
                bubbles: true,
                clientX: event.clientX,
                clientY: event.clientY,
                button: event.button
              }));
              return false;
            },
            contextmenu: (event) => {
              hostEl.dispatchEvent(new MouseEvent('contextmenu', {
                bubbles: true,
                clientX: event.clientX,
                clientY: event.clientY,
                button: event.button
              }));
              return false;
            },
            keydown: (event) => {
              return handleEditorKeyDownEvent(event);
            }
          })
        ]
      });
    }

    function replaceDocument(nextValue, options = {}) {
      if (!codeMirrorView) return;
      const content = String(nextValue || '');
      const selection = options.selection || { anchor: 0, head: 0 };

      suppressEditorInputEvents += 1;
      try {
        if (options.resetHistory) {
          const editable = codeMirrorView.state.facet(EditorView.editable) !== false;
          codeMirrorView.setState(buildEditorState(content, { editable, selection }));
          hostEl.setAttribute('aria-disabled', editable ? 'false' : 'true');
          return;
        }

        codeMirrorView.dispatch({
          changes: { from: 0, to: codeMirrorView.state.doc.length, insert: content },
          selection
        });
      } finally {
        suppressEditorInputEvents -= 1;
      }
    }

    function emitEditorScroll() {
      hostEl.dispatchEvent(new Event('scroll', { bubbles: true }));
    }

    function getSelectionRange() {
      const main = codeMirrorView ? codeMirrorView.state.selection.main : { from: 0, to: 0 };
      return { start: main.from, end: main.to };
    }

    function setSelectionRange(start, end = start, options = {}) {
      if (!codeMirrorView) return;
      const docLength = codeMirrorView.state.doc.length;
      const from = Math.max(0, Math.min(start, docLength));
      const to = Math.max(0, Math.min(end, docLength));
      codeMirrorView.dispatch({
        selection: { anchor: from, head: to },
        scrollIntoView: options.scrollIntoView !== false
      });
    }

    codeMirrorView = new EditorView({
      state: buildEditorState('', { editable: false }),
      parent: hostEl
    });

    codeMirrorView.scrollDOM.addEventListener('scroll', emitEditorScroll, { passive: true });

    Object.defineProperties(hostEl, {
      disabled: {
        get() {
          return !codeMirrorView || codeMirrorView.state.facet(EditorView.editable) === false;
        },
        set(value) {
          if (!codeMirrorView) return;
          codeMirrorView.dispatch({
            effects: editorEditableCompartment.reconfigure(EditorView.editable.of(!value))
          });
          hostEl.setAttribute('aria-disabled', value ? 'true' : 'false');
        }
      },
      value: {
        get() {
          return codeMirrorView ? codeMirrorView.state.doc.toString() : '';
        },
        set(nextValue) {
          replaceDocument(nextValue, { selection: { anchor: 0, head: 0 } });
        }
      },
      selectionStart: {
        get() {
          return getSelectionRange().start;
        },
        set(value) {
          const current = getSelectionRange();
          setSelectionRange(value, current.end);
        }
      },
      selectionEnd: {
        get() {
          return getSelectionRange().end;
        },
        set(value) {
          const current = getSelectionRange();
          setSelectionRange(current.start, value);
        }
      },
      scrollTop: {
        get() {
          return codeMirrorView ? codeMirrorView.scrollDOM.scrollTop : 0;
        },
        set(value) {
          if (codeMirrorView) codeMirrorView.scrollDOM.scrollTop = value;
        }
      },
      scrollLeft: {
        get() {
          return codeMirrorView ? codeMirrorView.scrollDOM.scrollLeft : 0;
        },
        set(value) {
          if (codeMirrorView) codeMirrorView.scrollDOM.scrollLeft = value;
        }
      },
      scrollHeight: {
        get() {
          return codeMirrorView ? codeMirrorView.scrollDOM.scrollHeight : 0;
        }
      },
      clientHeight: {
        get() {
          return codeMirrorView ? codeMirrorView.scrollDOM.clientHeight : 0;
        }
      },
      offsetWidth: {
        get() {
          return codeMirrorView ? codeMirrorView.scrollDOM.offsetWidth : hostEl.getBoundingClientRect().width;
        }
      }
    });

    hostEl.focus = function focus(options = {}) {
      if (!codeMirrorView) return;
      codeMirrorView.focus();
      if (options.preventScroll) {
        codeMirrorView.dispatch({ scrollIntoView: false });
      }
    };
    hostEl.setSelectionRange = setSelectionRange;
    hostEl.replaceDocument = replaceDocument;
    hostEl.getBoundingClientRect = function getEditorRect() {
      return codeMirrorView ? codeMirrorView.scrollDOM.getBoundingClientRect() : HTMLElement.prototype.getBoundingClientRect.call(hostEl);
    };
    hostEl.coordsAtPos = function coordsAtEditorPos(pos) {
      return codeMirrorView ? codeMirrorView.coordsAtPos(pos) : null;
    };
    hostEl.posAtCoords = function posAtEditorCoords(coords) {
      return codeMirrorView ? codeMirrorView.posAtCoords(coords) : null;
    };

    window.editorBridge = hostEl;
    window.dumpEditorAlignment = (reason = 'manual') => {
      scheduleEditorAlignmentLog(reason);
    };
    scheduleEditorAlignmentLog('editor-created');
    return hostEl;
  }

  function configureEditorWrap(enabled) {
    if (!codeMirrorView) return;
    codeMirrorView.dispatch({
      effects: editorWrapCompartment.reconfigure(enabled ? EditorView.lineWrapping : [])
    });
  }

  function configureLineNumbers(enabled) {
    if (!codeMirrorView) return;
    codeMirrorView.dispatch({
      effects: editorLineNumbersCompartment.reconfigure(enabled ? [lineNumbers()] : [])
    });
  }

  function getEditorLineNumbersStore() {
    try {
      const raw = window.localStorage.getItem(EDITOR_LINE_NUMBERS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (error) {
      return {};
    }
  }

  function setEditorLineNumbersStore(store) {
    try {
      window.localStorage.setItem(EDITOR_LINE_NUMBERS_STORAGE_KEY, JSON.stringify(store));
    } catch (error) {
      log('Failed to persist line number preference: ' + error.message);
    }
  }

  function isEditorLineNumbersEnabled() {
    const store = getEditorLineNumbersStore();
    return Boolean(store[currentCollectionKey]);
  }

  function persistEditorLineNumbersPreference(enabled) {
    const store = getEditorLineNumbersStore();
    if (enabled) {
      store[currentCollectionKey] = true;
    } else {
      delete store[currentCollectionKey];
    }
    setEditorLineNumbersStore(store);
  }

  function formatIndexHealthLabel(health) {
    if (!health || !health.phase || health.phase === 'idle') return '';
    if (health.phase === 'rebuilding' && health.progress && health.progress.total) {
      return `Index ${health.progress.processed}/${health.progress.total}`;
    }
    if (health.phase === 'checking') return 'Index checking';
    if (health.phase === 'repairing') return 'Index repairing';
    if (health.phase === 'error') return 'Index issue';
    return '';
  }

  function setPaneMode(mode, options = {}) {
    const nextMode = ['dual', 'source', 'preview'].includes(mode) ? mode : 'dual';
    paneMode = nextMode;
    document.body.classList.toggle('source-only', paneMode === 'source');
    document.body.classList.toggle('preview-only', paneMode === 'preview');
    window.__paneMode = paneMode;
    if (options.notifyMain !== false && window.api && window.api.setPaneMode) {
      window.api.setPaneMode(paneMode);
    }
    scheduleEditorAlignmentLog(`pane-mode:${paneMode}`);
  }

  function renderCollectionDisplay(collectionPath) {
    const displayPath = collectionPath || 'Default Collection';
    const healthLabel = formatIndexHealthLabel(currentIndexHealth);
    const titlePath = healthLabel ? `${displayPath} | ${healthLabel}` : displayPath;

    document.title = `${titlePath} - Notes at Work`;
  }

  async function refreshIndexHealth() {
    try {
      if (!window.api || !window.api.getIndexHealth) return;
      const nextHealth = await window.api.getIndexHealth();
      if (nextHealth && typeof nextHealth === 'object') {
        currentIndexHealth = nextHealth;
      }
    } catch (error) {
      log('Error updating index health display: ' + error.message);
    }
  }

  // Function to update collection display
  async function updateCollectionDisplay() {
    try {
      const [collectionInfo] = await Promise.all([
        window.api.getCurrentCollection(),
        refreshIndexHealth()
      ]);
      if (collectionInfo.path) {
        currentCollectionKey = collectionInfo.path;
        renderCollectionDisplay(collectionInfo.path);
      } else {
        currentCollectionKey = '__default_collection__';
        renderCollectionDisplay(null);
      }
      applyEditorWrapPreference(isEditorWrapEnabled(), { syncPreview: false });
      applyEditorLineNumbersPreference(isEditorLineNumbersEnabled());
      applySidebarCollapsedPreference(isSidebarCollapsed());
    } catch (error) {
      currentCollectionKey = '__default_collection__';
      document.title = 'Collection Error - Notes at Work';
      log('Error updating collection display: ' + error.message);
      applyEditorWrapPreference(isEditorWrapEnabled(), { syncPreview: false });
      applyEditorLineNumbersPreference(isEditorLineNumbersEnabled());
      applySidebarCollapsedPreference(isSidebarCollapsed());
    }
  }

  function getRecentViewsStore() {
    try {
      const raw = window.localStorage.getItem(RECENT_VIEWS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (error) {
      return {};
    }
  }

  function setRecentViewsStore(store) {
    try {
      window.localStorage.setItem(RECENT_VIEWS_STORAGE_KEY, JSON.stringify(store));
    } catch (error) {
      log('Failed to persist recent views: ' + error.message);
    }
  }

  function getCurrentCollectionRecentViews() {
    const store = getRecentViewsStore();
    return store[currentCollectionKey] && typeof store[currentCollectionKey] === 'object'
      ? store[currentCollectionKey]
      : {};
  }

  function getPinnedNotesStore() {
    try {
      const raw = window.localStorage.getItem(PINNED_NOTES_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (error) {
      return {};
    }
  }

  function setPinnedNotesStore(store) {
    try {
      window.localStorage.setItem(PINNED_NOTES_STORAGE_KEY, JSON.stringify(store));
    } catch (error) {
      log('Failed to persist pinned notes: ' + error.message);
    }
  }

  function getCurrentCollectionPinnedNotes() {
    const store = getPinnedNotesStore();
    return store[currentCollectionKey] && typeof store[currentCollectionKey] === 'object'
      ? store[currentCollectionKey]
      : {};
  }

  function getEditorWrapStore() {
    try {
      const raw = window.localStorage.getItem(EDITOR_WRAP_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (error) {
      return {};
    }
  }

  function setEditorWrapStore(store) {
    try {
      window.localStorage.setItem(EDITOR_WRAP_STORAGE_KEY, JSON.stringify(store));
    } catch (error) {
      log('Failed to persist editor wrap preference: ' + error.message);
    }
  }

  function isEditorWrapEnabled() {
    const store = getEditorWrapStore();
    return Boolean(store[currentCollectionKey]);
  }

  function applyEditorWrapPreference(wrapEnabled, options = {}) {
    const enabled = Boolean(wrapEnabled);
    configureEditorWrap(enabled);

    if (toggleWrapBtn) {
      toggleWrapBtn.textContent = enabled ? 'Wrap On' : 'Wrap Off';
      toggleWrapBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      toggleWrapBtn.classList.toggle('active', enabled);
      toggleWrapBtn.title = enabled ? 'Disable word wrap in the editor' : 'Enable word wrap in the editor';
    }

    if (options.syncPreview !== false) {
      syncPreviewToEditor();
      updateScrollDiagnostics(enabled ? 'wrap-on' : 'wrap-off');
    }
    scheduleEditorAlignmentLog(enabled ? 'wrap-enabled' : 'wrap-disabled');
  }

  function persistEditorWrapPreference(wrapEnabled) {
    const store = getEditorWrapStore();
    if (wrapEnabled) {
      store[currentCollectionKey] = true;
    } else {
      delete store[currentCollectionKey];
    }
    setEditorWrapStore(store);
  }

  function toggleEditorWrap() {
    const nextValue = !isEditorWrapEnabled();
    persistEditorWrapPreference(nextValue);
    applyEditorWrapPreference(nextValue);
  }

  function applyEditorLineNumbersPreference(lineNumbersEnabled) {
    const enabled = Boolean(lineNumbersEnabled);
    configureLineNumbers(enabled);

    if (toggleLineNumbersBtn) {
      toggleLineNumbersBtn.textContent = enabled ? 'Line # On' : 'Line # Off';
      toggleLineNumbersBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      toggleLineNumbersBtn.classList.toggle('active', enabled);
      toggleLineNumbersBtn.title = enabled ? 'Hide line numbers in the editor' : 'Show line numbers in the editor';
    }
    scheduleEditorAlignmentLog(enabled ? 'line-numbers-enabled' : 'line-numbers-disabled');
  }

  function toggleEditorLineNumbers() {
    const nextValue = !isEditorLineNumbersEnabled();
    persistEditorLineNumbersPreference(nextValue);
    applyEditorLineNumbersPreference(nextValue);
  }

  function getSidebarCollapsedStore() {
    try {
      const raw = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (error) {
      return {};
    }
  }

  function setSidebarCollapsedStore(store) {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, JSON.stringify(store));
    } catch (error) {
      log('Failed to persist sidebar preference: ' + error.message);
    }
  }

  function isSidebarCollapsed() {
    const store = getSidebarCollapsedStore();
    return Boolean(store[currentCollectionKey]);
  }

  function applySidebarCollapsedPreference(collapsed) {
    const isCollapsed = Boolean(collapsed);
    document.body.classList.toggle('sidebar-collapsed', isCollapsed);

    if (sidebarEl) {
      sidebarEl.setAttribute('aria-hidden', isCollapsed ? 'true' : 'false');
    }
    if (sidebarCollapseBtn) {
      sidebarCollapseBtn.textContent = isCollapsed ? '▶' : '◀';
      sidebarCollapseBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      sidebarCollapseBtn.title = isCollapsed ? 'Expand note sidebar' : 'Collapse note sidebar';
    }
    if (sidebarRestoreBtn) {
      sidebarRestoreBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      sidebarRestoreBtn.title = isCollapsed ? 'Expand note sidebar' : 'Collapse note sidebar';
    }
  }

  function persistSidebarCollapsedPreference(collapsed) {
    const store = getSidebarCollapsedStore();
    if (collapsed) {
      store[currentCollectionKey] = true;
    } else {
      delete store[currentCollectionKey];
    }
    setSidebarCollapsedStore(store);
  }

  function toggleSidebarCollapsed(forceCollapsed) {
    const nextValue = typeof forceCollapsed === 'boolean' ? forceCollapsed : !isSidebarCollapsed();
    persistSidebarCollapsedPreference(nextValue);
    applySidebarCollapsedPreference(nextValue);
  }

  function isFixedPinnedNote(note) {
    const slug = String((note && note.slug) || '');
    return slug === '__incomplete-tasks__' || /^home(?:-\d+)?$/i.test(slug);
  }

  function isUserPinnedNote(note) {
    if (!note || !note.path || isFixedPinnedNote(note)) return false;
    const pinnedNotes = getCurrentCollectionPinnedNotes();
    return Number(pinnedNotes[note.path] || 0) > 0;
  }

  function getPinnedRank(note) {
    if (note && note.slug === '__incomplete-tasks__') return 0;
    if (isFixedPinnedNote(note)) return 1;
    if (isUserPinnedNote(note)) return 2;
    return 3;
  }

  function syncPinnedNotesStore(notes) {
    const pinnedStore = getPinnedNotesStore();
    const currentPinned = pinnedStore[currentCollectionKey];
    if (!currentPinned || typeof currentPinned !== 'object') return;

    const validPaths = new Set(
      (Array.isArray(notes) ? notes : [])
        .map(note => note && note.path)
        .filter(Boolean)
    );

    let changed = false;
    const nextPinned = {};
    Object.entries(currentPinned).forEach(([pathValue, pinnedAt]) => {
      if (validPaths.has(pathValue) && Number(pinnedAt || 0) > 0) {
        nextPinned[pathValue] = Number(pinnedAt);
      } else {
        changed = true;
      }
    });

    if (!changed) return;

    if (Object.keys(nextPinned).length > 0) {
      pinnedStore[currentCollectionKey] = nextPinned;
    } else {
      delete pinnedStore[currentCollectionKey];
    }
    setPinnedNotesStore(pinnedStore);
  }

  function togglePinnedNote(note) {
    if (!note || !note.path || isFixedPinnedNote(note)) return;

    const pinnedStore = getPinnedNotesStore();
    const currentPinned = {
      ...(pinnedStore[currentCollectionKey] || {})
    };

    if (currentPinned[note.path]) {
      delete currentPinned[note.path];
    } else {
      currentPinned[note.path] = Date.now();
    }

    if (Object.keys(currentPinned).length > 0) {
      pinnedStore[currentCollectionKey] = currentPinned;
    } else {
      delete pinnedStore[currentCollectionKey];
    }

    setPinnedNotesStore(pinnedStore);
    notesCache = sortNotesByRecentViews(notesCache);
    renderNoteListWithBadges(notesCache);
  }

  function sortNotesByRecentViews(notes) {
    const recentViews = getCurrentCollectionRecentViews();
    const pinnedNotes = getCurrentCollectionPinnedNotes();
    return (Array.isArray(notes) ? notes : [])
      .map((note, index) => ({ note, index }))
      .sort((a, b) => {
        const aPinnedRank = getPinnedRank(a.note);
        const bPinnedRank = getPinnedRank(b.note);
        if (aPinnedRank !== bPinnedRank) return aPinnedRank - bPinnedRank;

        if (aPinnedRank === 2 && bPinnedRank === 2) {
          const aPinnedAt = Number(pinnedNotes[a.note.path] || 0);
          const bPinnedAt = Number(pinnedNotes[b.note.path] || 0);
          if (bPinnedAt !== aPinnedAt) return bPinnedAt - aPinnedAt;
        }

        const aViewedAt = Number(recentViews[a.note.path] || 0);
        const bViewedAt = Number(recentViews[b.note.path] || 0);
        if (bViewedAt !== aViewedAt) return bViewedAt - aViewedAt;
        return a.index - b.index;
      })
      .map(entry => entry.note);
  }

  function isPinnedNote(note) {
    return isFixedPinnedNote(note) || isUserPinnedNote(note);
  }

  function sortSearchResultsBySidebarOrder(results) {
    const recentViews = getCurrentCollectionRecentViews();
    const sidebarOrderByPath = new Map(
      (Array.isArray(notesCache) ? notesCache : []).map((note, index) => [note.path, index])
    );

    return (Array.isArray(results) ? results : [])
      .map((item, index) => ({ item, index }))
      .sort((a, b) => {
        const aSidebarIndex = sidebarOrderByPath.get(a.item.path);
        const bSidebarIndex = sidebarOrderByPath.get(b.item.path);
        const aInSidebar = Number.isInteger(aSidebarIndex);
        const bInSidebar = Number.isInteger(bSidebarIndex);

        if (aInSidebar && bInSidebar && aSidebarIndex !== bSidebarIndex) {
          return aSidebarIndex - bSidebarIndex;
        }

        const aViewedAt = Number(recentViews[a.item.path] || 0);
        const bViewedAt = Number(recentViews[b.item.path] || 0);
        if (bViewedAt !== aViewedAt) return bViewedAt - aViewedAt;

        if (aInSidebar !== bInSidebar) return aInSidebar ? -1 : 1;
        if (aInSidebar && bInSidebar) return aSidebarIndex - bSidebarIndex;
        return a.index - b.index;
      })
      .map(entry => entry.item);
  }

  function markNoteViewed(pathValue) {
    if (!pathValue || String(pathValue).startsWith('__virtual__/')) return;

    const store = getRecentViewsStore();
    const recentViews = {
      ...(store[currentCollectionKey] || {}),
      [pathValue]: Date.now()
    };

    const limitedEntries = Object.entries(recentViews)
      .sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0))
      .slice(0, 200);

    store[currentCollectionKey] = Object.fromEntries(limitedEntries);
    setRecentViewsStore(store);

    notesCache = sortNotesByRecentViews(notesCache);
    renderNoteListWithBadges(notesCache);
  }

  function updateNoteListSelection() {
    const buttons = noteListEl.querySelectorAll('button[data-path]');
    buttons.forEach(btn => {
      btn.classList.toggle('selected', !!currentPath && btn.dataset.path === currentPath);
      btn.setAttribute('aria-current', btn.dataset.path === currentPath ? 'true' : 'false');
    });
  }

  function resetSidebarScroll() {
    if (!noteListEl) return;
    noteListEl.scrollTop = 0;
  }
  
  function updateGlobalCurrentPath(path) {
    currentPath = path;
    window.currentPath = currentPath;
    updateNoteListSelection();
  }
  
  function updateGlobalSlugToPath(mapping) {
    slugToPath = mapping;
    window.slugToPath = slugToPath;
  }
  
  function updateGlobalDirty(isDirty, options = {}) {
    dirty = isDirty;
    window.dirty = dirty;
    if (!isDirty) {
      updateCurrentEditorEditedAt(null);
      return;
    }
    if (options.touchEditedAt !== false) {
      updateCurrentEditorEditedAt(options.editedAt || new Date().toISOString());
    }
  }
  
  function updateGlobalLinkStats(stats) {
    linkStats = stats && typeof stats === 'object' ? stats : {};
    window.linkStats = linkStats;
  }

  function updateCurrentNoteFreshness(freshness) {
    currentNoteFreshness = freshness && typeof freshness === 'object' ? { ...freshness } : null;
  }

  function updateCurrentNoteBaseSnapshot(snapshot) {
    if (!snapshot) {
      currentNoteBaseSnapshot = null;
      return;
    }

    currentNoteBaseSnapshot = {
      path: snapshot.path || currentPath || null,
      title: snapshot.title || noteTitleEl.textContent || '',
      content: String(snapshot.content || ''),
      freshness: snapshot.freshness && typeof snapshot.freshness === 'object'
        ? { ...snapshot.freshness }
        : null,
      capturedAt: snapshot.capturedAt || new Date().toISOString()
    };
  }

  function isHistoryAvailableForCurrentNote() {
    return Boolean(currentPath && !(currentVirtualNote && currentVirtualNote.editable === false));
  }

  function updateHistoryButtonState() {
    if (!historyBtn) return;
    historyBtn.disabled = !isHistoryAvailableForCurrentNote();
  }

  function setAutosaveStatus(text, options = {}) {
    if (!autosaveStatus) return;
    const nextText = String(text || '');
    const shouldPreserveConflict =
      !options.allowConflictOverride &&
      saveConflictState &&
      (nextText === 'Saved' || nextText === 'Idle');

    autosaveStatus.textContent = shouldPreserveConflict ? 'Conflict detected' : nextText;
  }

  function renderNoteStateIndicator() {
    if (!noteStateIndicator) return;

    let text = '';
    let className = 'note-state-indicator';
    let title = '';

    if (saveConflictState) {
      text = 'Save conflict';
      className += ' visible conflict';
      title = saveConflictState.message || 'Save conflict detected';
    } else if (pendingExternalChange) {
      text = 'Changed on disk';
      className += ' visible external';
      title = 'This note changed on disk while you have unsaved edits';
    }

    noteStateIndicator.className = className;
    noteStateIndicator.classList.toggle('actionable', Boolean(saveConflictState || pendingExternalChange));
    noteStateIndicator.textContent = text;
    noteStateIndicator.title = title;
  }

  function setPendingExternalChange(state) {
    pendingExternalChange = state ? { ...state } : null;
    window.pendingExternalChange = pendingExternalChange;
    if (!pendingExternalChange && !saveConflictState) {
      closeConflictRecoveryModal({ preserveState: false });
    }
    renderNoteStateIndicator();
  }

  function setSaveConflictState(state) {
    saveConflictState = state ? { ...state } : null;
    window.saveConflict = saveConflictState;
    if (!saveConflictState && !pendingExternalChange) {
      closeConflictRecoveryModal({ preserveState: false });
    }
    renderNoteStateIndicator();
  }

  function trace(msg) {
    if (TRACE_MODE) log(msg);
  }

  function collectNoteListSnapshot(limit = 5) {
    if (!noteListEl) return [];
    return Array.from(noteListEl.querySelectorAll('.note-open-btn'))
      .slice(0, limit)
      .map((button) => ({
        text: button.textContent ? button.textContent.trim() : '',
        path: button.dataset.path || '',
        selected: button.classList.contains('selected'),
        pinned: button.classList.contains('pinned')
      }));
  }

  function logNavigationState(label, extra = {}) {
    console.log(`RENDERER: NAV ${label} ${JSON.stringify({
      currentPath,
      currentTitle: noteTitleEl ? noteTitleEl.textContent : '',
      dirty,
      stateRevision: stateRevisionController.current,
      openRevision,
      noteList: collectNoteListSnapshot(),
      ...extra
    })}`);
  }

  function formatScrollNumber(value) {
    return Number.isFinite(value) ? Math.round(value) : 0;
  }

  function formatScrollProgress(value) {
    return `${(Math.min(Math.max(value, 0), 1) * 100).toFixed(1)}%`;
  }

  function getScrollElementLabel(el) {
    if (el === editorEl) return 'editor';
    if (el === previewEl) return 'preview';
    if (el && typeof el.id === 'string' && el.id) return el.id;
    return 'unknown';
  }

  function getCurrentEditorSelectionSourceLine() {
    if (!codeMirrorView) return null;
    try {
      return codeMirrorView.state.doc.lineAt(codeMirrorView.state.selection.main.head).number;
    } catch (_error) {
      return null;
    }
  }

  function recordScrollDecision(label, details = {}) {
    lastScrollDecisionLabel = label;
    const entry = {
      seq: ++scrollDecisionSequence,
      label,
      editorTop: formatScrollNumber(editorEl ? editorEl.scrollTop : 0),
      previewTop: formatScrollNumber(previewEl ? previewEl.scrollTop : 0),
      editorRange: formatScrollNumber(getScrollableRange(editorEl)),
      previewRange: formatScrollNumber(getScrollableRange(previewEl)),
      editorTopLine: getTopVisibleEditorSourceLine(),
      editorBottomLine: getBottomVisibleEditorSourceLine(),
      previewTopLine: getTopVisiblePreviewSourceLine(),
      previewBottomLine: getBottomVisiblePreviewSourceLine(),
      activeSourceLine: getCurrentEditorSelectionSourceLine(),
      pendingMode: pendingEditorSelectionSyncMode,
      effectivePendingMode: getPendingEditorSelectionSyncMode(),
      suppressNextEditorScrollSyncCount,
      pendingExplicitPreviewScrollPlan,
      pendingSyncSource: getScrollElementLabel(scrollSyncState.pending?.sourceEl),
      pendingSyncTarget: getScrollElementLabel(scrollSyncState.pending?.targetEl),
      editorFocused: isEditorFocused(),
      ...details
    };
    scrollDecisionTrace.push(entry);
    while (scrollDecisionTrace.length > SCROLL_DECISION_TRACE_LIMIT) scrollDecisionTrace.shift();
    if (window.__scrollDecisionDebugEnabled !== false) {
      console.log(`RENDERER: Scroll decision ${JSON.stringify(entry)}`);
    }
    return entry;
  }

  function getScrollableRange(el) {
    if (!el) return 0;
    return Math.max(el.scrollHeight - el.clientHeight, 0);
  }

  function getScrollProgress(el) {
    const range = getScrollableRange(el);
    if (range <= 0) return 0;
    return Math.min(Math.max(el.scrollTop / range, 0), 1);
  }

  function setScrollProgress(el, progress, suppressKey, reason = 'set-scroll-progress') {
    if (!el) return;
    const range = getScrollableRange(el);
    const clampedProgress = Math.min(Math.max(progress, 0), 1);
    const nextScrollTop = range * clampedProgress;

    recordScrollDecision('scroll-progress', {
      target: getScrollElementLabel(el),
      reason,
      suppressKey,
      progress: Number(clampedProgress.toFixed(4)),
      nextScrollTop: formatScrollNumber(nextScrollTop)
    });
    setElementScrollTop(el, nextScrollTop, suppressKey, reason);
  }

  function setElementScrollTop(el, nextScrollTop, suppressKey, reason = 'set-scroll-top') {
    if (!el) return;
    const range = getScrollableRange(el);
    const clampedScrollTop = Math.min(Math.max(nextScrollTop, 0), range);

    if (Math.abs(el.scrollTop - clampedScrollTop) < 1) {
      recordScrollDecision('scroll-write-skipped', {
        target: getScrollElementLabel(el),
        reason,
        suppressKey,
        currentScrollTop: formatScrollNumber(el.scrollTop),
        nextScrollTop: formatScrollNumber(clampedScrollTop)
      });
      return;
    }

    recordScrollDecision('scroll-write-applied', {
      target: getScrollElementLabel(el),
      reason,
      suppressKey,
      currentScrollTop: formatScrollNumber(el.scrollTop),
      nextScrollTop: formatScrollNumber(clampedScrollTop)
    });
    scrollSyncState[suppressKey] = true;
    el.scrollTop = clampedScrollTop;
    requestAnimationFrame(() => {
      scrollSyncState[suppressKey] = false;
    });
  }

  function isElementScrolledToBottom(el, epsilon = 8) {
    if (!el) return false;
    return getScrollableRange(el) - el.scrollTop <= epsilon;
  }

  function getTopVisibleEditorSourceLine() {
    if (!codeMirrorView) return null;
    const scrollRect = codeMirrorView.scrollDOM.getBoundingClientRect();
    const topHeight = scrollRect.top - codeMirrorView.documentTop;
    const block = codeMirrorView.lineBlockAtHeight(topHeight);
    if (!block) return null;
    return codeMirrorView.state.doc.lineAt(block.from).number;
  }

  function getBottomVisibleEditorSourceLine() {
    if (!codeMirrorView) return null;
    const scrollRect = codeMirrorView.scrollDOM.getBoundingClientRect();
    const bottomHeight = scrollRect.bottom - codeMirrorView.documentTop - 1;
    const block = codeMirrorView.lineBlockAtHeight(Math.max(bottomHeight, 0));
    if (!block) return null;
    return codeMirrorView.state.doc.lineAt(block.from).number;
  }

  function buildPreviewLineAnchors(rootEl = previewEl) {
    scrollSyncState.previewLineAnchors = collectPreviewLineAnchors(rootEl);
  }

  function getTopVisiblePreviewSourceLine(rootEl = previewEl) {
    return getVisiblePreviewSourceLine(rootEl, scrollSyncState.previewLineAnchors || []);
  }

  function getBottomVisiblePreviewSourceLine(rootEl = previewEl) {
    return getBottomVisiblePreviewSourceLineForRoot(rootEl, scrollSyncState.previewLineAnchors || []);
  }

  function findPreviewAnchorForLine(sourceLine) {
    return matchPreviewAnchorForLine(scrollSyncState.previewLineAnchors || [], sourceLine);
  }

  function getActiveEditorSourceLine() {
    if (codeMirrorView) {
      return codeMirrorView.state.doc.lineAt(codeMirrorView.state.selection.main.head).number;
    }

    const value = editorEl?.value || '';
    const position = Math.max(0, Math.min(editorEl?.selectionStart || 0, value.length));
    return value.slice(0, position).split('\n').length;
  }

  function getEditorSelectionViewportOffset() {
    if (!codeMirrorView) return null;

    const editorRect = codeMirrorView.scrollDOM.getBoundingClientRect();
    const position = codeMirrorView.state.selection.main.head;
    const coords = codeMirrorView.coordsAtPos(position);
    if (coords) {
      const midpoint = ((coords.top ?? editorRect.top) + (coords.bottom ?? coords.top ?? editorRect.top)) / 2;
      return Math.min(Math.max(midpoint - editorRect.top, 0), editorRect.height);
    }

    const block = codeMirrorView.lineBlockAt(position);
    if (!block) return null;
    const midpoint = (block.top + codeMirrorView.documentTop) + (block.height / 2);
    return Math.min(Math.max(midpoint - editorRect.top, 0), editorRect.height);
  }

  function clearPreviewActiveLineHighlight() {
    activePreviewHighlightElements.forEach((el) => {
      el.classList.remove('preview-active-source-line');
    });
    activePreviewHighlightBars.forEach((barEl) => {
      if (barEl && barEl.parentNode) {
        barEl.parentNode.removeChild(barEl);
      }
    });
    activePreviewHighlightElements = [];
    activePreviewHighlightBars = [];
  }

  function refreshPreviewHighlightBars() {
    activePreviewHighlightBars.forEach((barEl) => {
      if (barEl && barEl.parentNode) {
        barEl.parentNode.removeChild(barEl);
      }
    });
    activePreviewHighlightBars = [];

    if (!previewEl || !activePreviewHighlightElements.length) return;

    const rootRect = previewEl.getBoundingClientRect();
    activePreviewHighlightBars = activePreviewHighlightElements.map((el) => {
      const rect = el.getBoundingClientRect();
      const barEl = document.createElement('div');
      barEl.className = 'preview-active-source-line-bar';
      barEl.style.top = `${previewEl.scrollTop + rect.top - rootRect.top}px`;
      barEl.style.height = `${Math.max(rect.height, 1)}px`;
      previewEl.appendChild(barEl);
      return barEl;
    });
  }

  function ensurePreviewHighlightVisible(options = {}) {
    if (!previewEl || !activePreviewHighlightElements.length) return;
    refreshPreviewHighlightBars();
    if (options.allowScroll === false) return;

    const rootRect = previewEl.getBoundingClientRect();
    const margin = 12;
    let top = Infinity;
    let bottom = -Infinity;

    activePreviewHighlightElements.forEach((el) => {
      const rect = el.getBoundingClientRect();
      top = Math.min(top, rect.top);
      bottom = Math.max(bottom, rect.bottom);
    });

    if (!Number.isFinite(top) || !Number.isFinite(bottom)) return;

    const minVisibleTop = rootRect.top + margin;
    const maxVisibleBottom = rootRect.bottom - margin;

    if (top < minVisibleTop) {
      setElementScrollTop(previewEl, previewEl.scrollTop + (top - minVisibleTop), 'suppressPreview', 'highlight-visible-top');
      return;
    }

    if (bottom > maxVisibleBottom) {
      setElementScrollTop(previewEl, previewEl.scrollTop + (bottom - maxVisibleBottom), 'suppressPreview', 'highlight-visible-bottom');
    }
  }

  function updatePreviewActiveLineHighlight(sourceLine = getActiveEditorSourceLine(), options = {}) {
    if (!previewEl) return;

    const nextSourceLine = Number.isFinite(sourceLine) ? sourceLine : null;
    const allowHighlightScroll = options.allowScroll === false
      ? false
      : !shouldLockPreviewToEditorBottomForCaretSync(nextSourceLine);
    if (nextSourceLine === activePreviewHighlightLine && activePreviewHighlightElements.length) {
      ensurePreviewHighlightVisible({ allowScroll: allowHighlightScroll });
      return;
    }

    clearPreviewActiveLineHighlight();
    activePreviewHighlightLine = nextSourceLine;
    if (!Number.isFinite(nextSourceLine)) return;

    const matchingAnchors = matchPreviewHighlightAnchorsForLine(scrollSyncState.previewLineAnchors || [], nextSourceLine);
    activePreviewHighlightElements = matchingAnchors.map((anchor) => anchor.el).filter(Boolean);
    activePreviewHighlightElements.forEach((el) => {
      el.classList.add('preview-active-source-line');
    });
    ensurePreviewHighlightVisible({ allowScroll: allowHighlightScroll });
  }

  function schedulePreviewActiveLineHighlight(sourceLine = null) {
    pendingPreviewHighlightLine = Number.isFinite(sourceLine) ? sourceLine : getActiveEditorSourceLine();
    if (pendingPreviewHighlightHandle) return;

    pendingPreviewHighlightHandle = requestAnimationFrame(() => {
      pendingPreviewHighlightHandle = 0;
      updatePreviewActiveLineHighlight(pendingPreviewHighlightLine);
    });
  }

  function resolvePreviewScrollPlanForCaretSync(sourceLine = null) {
    const nextSourceLine = Number.isFinite(sourceLine) ? sourceLine : getActiveEditorSourceLine();
    if (shouldLockPreviewToEditorBottomForCaretSync(nextSourceLine)) {
      return {
        sourceLine: nextSourceLine,
        scrollTop: getScrollableRange(previewEl),
        strategy: 'caret-bottom-lock',
        targetViewportOffset: null
      };
    }

    if (isPreviewSourceLineVisible(previewEl, scrollSyncState.previewLineAnchors || [], nextSourceLine)) {
      return {
        sourceLine: nextSourceLine,
        scrollTop: previewEl.scrollTop,
        strategy: 'caret-visible-preserve',
        targetViewportOffset: null
      };
    }

    const targetViewportOffset = getEditorSelectionViewportOffset();
    const scrollTop = getPreviewScrollTopForSourceLine(nextSourceLine, {
      alignToBottom: false,
      targetViewportOffset
    });
    return {
      sourceLine: nextSourceLine,
      scrollTop,
      strategy: 'caret-viewport-offset',
      targetViewportOffset: Number.isFinite(targetViewportOffset)
        ? formatScrollNumber(targetViewportOffset)
        : null
    };
  }

  function schedulePreviewSelectedLineSync(sourceLine = null) {
    pendingPreviewSelectedLineSyncSourceLine = Number.isFinite(sourceLine) ? sourceLine : getActiveEditorSourceLine();
    recordScrollDecision('caret-sync-queued', {
      sourceLine: pendingPreviewSelectedLineSyncSourceLine
    });
    if (pendingPreviewSelectedLineSyncHandle) return;

    pendingExplicitPreviewScrollPlan = true;
    suppressNextEditorScrollSyncCount = Math.max(suppressNextEditorScrollSyncCount, 2);
    pendingPreviewSelectedLineSyncHandle = requestAnimationFrame(() => {
      pendingPreviewSelectedLineSyncHandle = 0;
      const nextSourceLine = pendingPreviewSelectedLineSyncSourceLine;
      pendingPreviewSelectedLineSyncSourceLine = null;
      try {
        const nextPlan = resolvePreviewScrollPlanForCaretSync(nextSourceLine);
        if (!nextPlan) return;
        recordScrollDecision('caret-sync-plan', {
          sourceLine: nextPlan.sourceLine,
          strategy: nextPlan.strategy,
          targetViewportOffset: nextPlan.targetViewportOffset,
          nextScrollTop: formatScrollNumber(nextPlan.scrollTop)
        });
        if (Number.isFinite(nextPlan.scrollTop)) {
          setElementScrollTop(previewEl, nextPlan.scrollTop, 'suppressPreview', nextPlan.strategy);
        }
        updatePreviewActiveLineHighlight(nextPlan.sourceLine, { allowScroll: false });
      } finally {
        pendingExplicitPreviewScrollPlan = false;
      }
    });
  }

  function schedulePreviewViewportSync(reason = 'selection-scroll') {
    if (pendingPreviewViewportSyncHandle) return;

    pendingPreviewViewportSyncHandle = requestAnimationFrame(() => {
      pendingPreviewViewportSyncHandle = 0;
      recordScrollDecision('scroll-mode-sync', {
        reason
      });
      queueScrollSync(editorEl, previewEl, 'suppressPreview');
      updateScrollDiagnostics('editor-scroll-mode-sync');
      logScrollState('editor-scroll-mode-sync');
    });
  }

  function getPreviewScrollTopForSourceLine(sourceLine, options = {}) {
    if (!Number.isFinite(sourceLine)) return false;
    const anchor = findPreviewAnchorForLine(sourceLine);
    if (!anchor?.el) return null;

    const rootRect = previewEl.getBoundingClientRect();
    const anchorRect = anchor.el.getBoundingClientRect();
    let targetOffset = 0;
    if (anchor.span > 1 && sourceLine >= anchor.startLine && sourceLine <= anchor.endLine && anchorRect.height > 1) {
      const progress = (sourceLine - anchor.startLine) / (anchor.span - 1);
      targetOffset = anchorRect.height * Math.min(Math.max(progress, 0), 1);
    }
    const desiredViewportOffset = Number.isFinite(options.targetViewportOffset)
      ? Math.min(Math.max(options.targetViewportOffset, 0), rootRect.height)
      : options.alignToBottom
        ? rootRect.height
        : 0;
    const currentViewportOffset = (anchorRect.top - rootRect.top) + targetOffset;
    return previewEl.scrollTop + currentViewportOffset - desiredViewportOffset;
  }

  function syncEditorLineToPreview(sourceLine, alignToBottom = false, targetViewportOffset = null) {
    const nextScrollTop = getPreviewScrollTopForSourceLine(sourceLine, {
      alignToBottom,
      targetViewportOffset
    });
    if (!Number.isFinite(nextScrollTop)) return false;
    setElementScrollTop(previewEl, nextScrollTop, 'suppressPreview', alignToBottom ? 'editor-line-to-preview-bottom' : 'editor-line-to-preview');
    return true;
  }

  function syncEditorTopLineToPreview() {
    return syncEditorLineToPreview(getTopVisibleEditorSourceLine());
  }

  function syncEditorBottomLineToPreview() {
    return syncEditorLineToPreview(getBottomVisibleEditorSourceLine(), true);
  }

  function syncEditorBottomToPreviewBottom() {
    setElementScrollTop(previewEl, getScrollableRange(previewEl), 'suppressPreview', 'editor-bottom-to-preview-bottom');
    return true;
  }

  function shouldPreferBottomPreviewAlignment() {
    if (!codeMirrorView) return false;
    const bottomLine = getBottomVisibleEditorSourceLine();
    if (!Number.isFinite(bottomLine)) return false;
    return bottomLine >= codeMirrorView.state.doc.lines;
  }

  function shouldLockPreviewToEditorBottomForCaretSync(sourceLine = getActiveEditorSourceLine()) {
    if (!codeMirrorView || !Number.isFinite(sourceLine)) return false;
    const lastLine = codeMirrorView.state.doc.lines;
    if (sourceLine < lastLine) return false;
    return shouldPreferBottomPreviewAlignment() || isElementScrolledToBottom(editorEl);
  }

  function shouldPreferBottomEditorAlignment() {
    if (!codeMirrorView) return false;
    const bottomLine = getBottomVisiblePreviewSourceLine();
    if (!Number.isFinite(bottomLine)) return false;
    return bottomLine >= codeMirrorView.state.doc.lines;
  }

  function syncPreviewTopLineToEditor() {
    if (!codeMirrorView) return false;
    const sourceLine = getTopVisiblePreviewSourceLine();
    if (!Number.isFinite(sourceLine)) return false;

    const maxLine = codeMirrorView.state.doc.lines;
    const clampedLine = Math.min(Math.max(sourceLine, 1), maxLine);
    const line = codeMirrorView.state.doc.line(clampedLine);
    const block = codeMirrorView.lineBlockAt(line.from);
    if (!block) return false;

    const scrollRect = codeMirrorView.scrollDOM.getBoundingClientRect();
    const viewportTop = scrollRect.top - codeMirrorView.documentTop;
    const nextScrollTop = codeMirrorView.scrollDOM.scrollTop + (block.top - viewportTop);
    setElementScrollTop(editorEl, nextScrollTop, 'suppressEditor', 'preview-top-line-to-editor');
    return true;
  }

  function syncPreviewBottomLineToEditor() {
    if (!codeMirrorView) return false;
    const sourceLine = getBottomVisiblePreviewSourceLine();
    if (!Number.isFinite(sourceLine)) return false;

    const maxLine = codeMirrorView.state.doc.lines;
    const clampedLine = Math.min(Math.max(sourceLine, 1), maxLine);
    const line = codeMirrorView.state.doc.line(clampedLine);
    const block = codeMirrorView.lineBlockAt(line.from);
    if (!block) return false;

    const scrollRect = codeMirrorView.scrollDOM.getBoundingClientRect();
    const viewportBottom = scrollRect.bottom - codeMirrorView.documentTop;
    const nextScrollTop = codeMirrorView.scrollDOM.scrollTop + ((block.top + block.height) - viewportBottom);
    setElementScrollTop(editorEl, nextScrollTop, 'suppressEditor', 'preview-bottom-line-to-editor');
    return true;
  }

  function syncPreviewBottomToEditorBottom() {
    setElementScrollTop(editorEl, getScrollableRange(editorEl), 'suppressEditor', 'preview-bottom-to-editor-bottom');
    return true;
  }

  function flushQueuedScrollSync() {
    scrollSyncState.frameRequested = false;
    const pending = scrollSyncState.pending;
    scrollSyncState.pending = null;
    if (!pending) return;

    let synced = false;
    if (pending.sourceEl === editorEl && pending.targetEl === previewEl) {
      if (isElementScrolledToBottom(editorEl)) {
        recordScrollDecision('queued-sync-decision', {
          source: 'editor',
          target: 'preview',
          strategy: 'editor-bottom-to-preview-bottom'
        });
        synced = syncEditorBottomToPreviewBottom();
      } else if (shouldPreferBottomPreviewAlignment()) {
        recordScrollDecision('queued-sync-decision', {
          source: 'editor',
          target: 'preview',
          strategy: 'editor-bottom-line-to-preview'
        });
        synced = syncEditorBottomLineToPreview();
      } else {
        recordScrollDecision('queued-sync-decision', {
          source: 'editor',
          target: 'preview',
          strategy: 'editor-top-line-to-preview'
        });
        synced = syncEditorTopLineToPreview();
      }
    } else if (pending.sourceEl === previewEl && pending.targetEl === editorEl) {
      if (isElementScrolledToBottom(previewEl)) {
        recordScrollDecision('queued-sync-decision', {
          source: 'preview',
          target: 'editor',
          strategy: 'preview-bottom-to-editor-bottom'
        });
        synced = syncPreviewBottomToEditorBottom();
      } else if (shouldPreferBottomEditorAlignment()) {
        recordScrollDecision('queued-sync-decision', {
          source: 'preview',
          target: 'editor',
          strategy: 'preview-bottom-line-to-editor'
        });
        synced = syncPreviewBottomLineToEditor();
      } else {
        recordScrollDecision('queued-sync-decision', {
          source: 'preview',
          target: 'editor',
          strategy: 'preview-top-line-to-editor'
        });
        synced = syncPreviewTopLineToEditor();
      }
    }

    if (!synced) {
      const progress = getScrollProgress(pending.sourceEl);
      recordScrollDecision('queued-sync-fallback', {
        source: getScrollElementLabel(pending.sourceEl),
        target: getScrollElementLabel(pending.targetEl),
        progress: Number(progress.toFixed(4))
      });
      setScrollProgress(pending.targetEl, progress, pending.suppressKey, 'queued-sync-progress-fallback');
    }
  }

  function queueScrollSync(sourceEl, targetEl, suppressKey) {
    scrollSyncState.pending = { sourceEl, targetEl, suppressKey };
    recordScrollDecision('queue-scroll-sync', {
      source: getScrollElementLabel(sourceEl),
      target: getScrollElementLabel(targetEl),
      suppressKey
    });
    if (scrollSyncState.frameRequested) return;

    scrollSyncState.frameRequested = true;
    requestAnimationFrame(flushQueuedScrollSync);
  }

  function syncPreviewToEditor() {
    queueScrollSync(editorEl, previewEl, 'suppressPreview');
  }

  function updateScrollDiagnostics(reason = 'idle') {
    if (!scrollMetricsEl || scrollMetricsEl.style.display === 'none') return;

    const editorRange = getScrollableRange(editorEl);
    const previewRange = getScrollableRange(previewEl);
    const editorProgress = getScrollProgress(editorEl);
    const previewProgress = getScrollProgress(previewEl);
    const ratio = editorRange > 0 ? previewRange / editorRange : 0;
    const editorTopLine = getTopVisibleEditorSourceLine();
    const previewTopLine = getTopVisiblePreviewSourceLine();

    scrollMetricsEl.textContent =
      `Scroll Diagnostics (${reason})\n` +
      `editor  top=${formatScrollNumber(editorEl.scrollTop)} range=${formatScrollNumber(editorRange)} progress=${formatScrollProgress(editorProgress)}\n` +
      `preview top=${formatScrollNumber(previewEl.scrollTop)} range=${formatScrollNumber(previewRange)} progress=${formatScrollProgress(previewProgress)}\n` +
      `top lines editor=${editorTopLine || 0} preview=${previewTopLine || 0}\n` +
      `range ratio preview/editor=${ratio.toFixed(3)}\n` +
      `delta progress=${Math.abs(editorProgress - previewProgress).toFixed(4)}\n` +
      `last decision=${lastScrollDecisionLabel}`;
  }

  function logScrollState(reason) {
    console.log(
      `RENDERER: Scroll state [${reason}] ` +
      JSON.stringify({
        editorTop: formatScrollNumber(editorEl.scrollTop),
        editorRange: formatScrollNumber(getScrollableRange(editorEl)),
        previewTop: formatScrollNumber(previewEl.scrollTop),
        previewRange: formatScrollNumber(getScrollableRange(previewEl)),
        editorTopLine: getTopVisibleEditorSourceLine(),
        previewTopLine: getTopVisiblePreviewSourceLine(),
        editorFocused: isEditorFocused()
      })
    );
  }

  function bindPreviewScrollSyncObservers(rootEl = previewEl) {
    if (!rootEl) return;

    const images = rootEl.querySelectorAll('img');
    images.forEach((img) => {
      if (img.complete) return;
      img.addEventListener('load', syncPreviewToEditor, { once: true });
      img.addEventListener('error', syncPreviewToEditor, { once: true });
    });
  }

  function beginStateRevision() {
    return stateRevisionController.bump();
  }

  function isActiveStateRevision(revision) {
    return stateRevisionController.isCurrent(revision);
  }

  function isActivePreviewRender(revision, expectedOpenRevision, renderId = null) {
    if (!isActiveStateRevision(revision)) return false;
    if (expectedOpenRevision !== openRevision) return false;
    if (renderId !== null && renderId !== previewRenderSequence) return false;
    return true;
  }

  function getCurrentSlug(pathValue = currentPath) {
    if (!pathValue) return null;
    return pathValue.split('/').pop().replace(/\.md$/, '');
  }

  function syncNoteNavigationTrail(targetPath, options = {}) {
    if (!targetPath || String(targetPath).startsWith('__virtual__/')) return;

    const existingTargetIndex = noteNavigationTrail.lastIndexOf(targetPath);
    if (options.navigationMode === 'backlink' && existingTargetIndex >= 0) {
      noteNavigationTrail.splice(existingTargetIndex + 1);
      return;
    }

    const sourcePath = options.navigationSourcePath || (
      currentPath && currentPath !== targetPath ? currentPath : null
    );
    if (sourcePath && !String(sourcePath).startsWith('__virtual__/')) {
      const sourceIndex = noteNavigationTrail.lastIndexOf(sourcePath);
      if (sourceIndex >= 0) {
        noteNavigationTrail.splice(sourceIndex + 1);
      } else if (noteNavigationTrail[noteNavigationTrail.length - 1] !== sourcePath) {
        noteNavigationTrail.push(sourcePath);
      }
    }

    const duplicateTargetIndex = noteNavigationTrail.lastIndexOf(targetPath);
    if (duplicateTargetIndex >= 0) {
      noteNavigationTrail.splice(duplicateTargetIndex, noteNavigationTrail.length - duplicateTargetIndex);
    }
    noteNavigationTrail.push(targetPath);

    if (noteNavigationTrail.length > MAX_NOTE_NAVIGATION_TRAIL) {
      noteNavigationTrail.splice(0, noteNavigationTrail.length - MAX_NOTE_NAVIGATION_TRAIL);
    }
  }

  function getPreferredBacklinkSourceSlug(pathValue = currentPath) {
    if (!pathValue) return null;
    const currentTrailIndex = noteNavigationTrail.lastIndexOf(pathValue);
    if (currentTrailIndex <= 0) return null;
    return getCurrentSlug(noteNavigationTrail[currentTrailIndex - 1]);
  }

  function captureEditorSelectionState() {
    return {
      start: editorEl.selectionStart,
      end: editorEl.selectionEnd,
      scrollTop: editorEl.scrollTop,
      scrollLeft: editorEl.scrollLeft
    };
  }

  function restoreEditorSelectionState(selectionState) {
    if (!selectionState) return;
    const maxOffset = editorEl.value.length;
    editorEl.setSelectionRange(Math.min(selectionState.start, maxOffset), Math.min(selectionState.end, maxOffset), { scrollIntoView: false });
    editorEl.scrollTop = selectionState.scrollTop;
    editorEl.scrollLeft = selectionState.scrollLeft;
    const expectedPath = currentPath;
    const expectedRevision = openRevision;
    codeMirrorView.requestMeasure({
      read: () => null,
      write: () => {
        if (currentPath !== expectedPath || openRevision !== expectedRevision) return;
        editorEl.scrollTop = selectionState.scrollTop;
        editorEl.scrollLeft = selectionState.scrollLeft;
      }
    });
  }

  function getLinkStatsForSlug(slug) {
    const stats = (slug && linkStats[slug]) || {};
    return {
      outbound: typeof stats.outbound === 'number' ? stats.outbound : 0,
      outboundTo: Array.isArray(stats.outboundTo) ? stats.outboundTo : [],
      inbound: typeof stats.inbound === 'number' ? stats.inbound : 0,
      inboundFrom: Array.isArray(stats.inboundFrom) ? stats.inboundFrom : []
    };
  }

  function applyAuthoritativeLinkState(stats, options = {}) {
    updateGlobalLinkStats(stats);
    if (options.currentPath !== undefined) {
      updateGlobalCurrentPath(options.currentPath);
    }
    if (options.clearBacklinks) {
      backlinksBody.textContent = 'None';
    } else {
      refreshBacklinksPanel();
    }
    updateNoteListBadges();
  }

  function clearOpenNoteState() {
    closeNoteHistoryModal({ preserveState: false });
    closeConflictRecoveryModal({ preserveState: false });
    updateGlobalCurrentPath(null);
    currentVirtualNote = null;
    updateCurrentNoteFreshness(null);
    updateCurrentNoteBaseSnapshot(null);
    setPendingExternalChange(null);
    setSaveConflictState(null);
    updateGlobalDirty(false);
    editorEl.replaceDocument('', { resetHistory: true });
    editorEl.disabled = true;
    previewEl.innerHTML = '';
    buildPreviewLineAnchors(previewEl);
    if (pendingPreviewSelectedLineSyncHandle) {
      cancelAnimationFrame(pendingPreviewSelectedLineSyncHandle);
      pendingPreviewSelectedLineSyncHandle = 0;
    }
    pendingPreviewSelectedLineSyncSourceLine = null;
    if (pendingPreviewViewportSyncHandle) {
      cancelAnimationFrame(pendingPreviewViewportSyncHandle);
      pendingPreviewViewportSyncHandle = 0;
    }
    pendingExplicitPreviewScrollPlan = false;
    if (pendingPreviewHighlightHandle) {
      cancelAnimationFrame(pendingPreviewHighlightHandle);
      pendingPreviewHighlightHandle = 0;
    }
    pendingPreviewHighlightLine = null;
    clearPreviewActiveLineHighlight();
    activePreviewHighlightLine = null;
    noteTitleEl.textContent = '';
    saveBtn.disabled = true;
    updateHistoryButtonState();
    renameBtn.disabled = true;
    deleteBtn.disabled = true;
    if (attachBtn) attachBtn.disabled = true;
    setAutosaveStatus('Idle', { allowConflictOverride: true });
    backlinksBody.textContent = 'None';
    updateScrollDiagnostics('clear');
  }

  function pickFallbackNotePath(deletedPath) {
    const remainingNotes = (Array.isArray(notesCache) ? notesCache : [])
      .filter(note => note && note.path && note.path !== deletedPath);
    if (!remainingNotes.length) return null;

    const previousNotes = Array.isArray(notesCache) ? notesCache : [];
    const deletedIndex = previousNotes.findIndex(note => note && note.path === deletedPath);
    if (deletedIndex < 0) return remainingNotes[0].path;

    const fallbackIndex = Math.min(deletedIndex, remainingNotes.length - 1);
    return remainingNotes[fallbackIndex] && remainingNotes[fallbackIndex].path
      ? remainingNotes[fallbackIndex].path
      : remainingNotes[0].path;
  }

  let currentPath = null;
  let dirty = false;
  let movingNote = false;
  let autosaveTimer = null;
  const DEFAULT_AUTOSAVE_MS = 15000;
  const configuredAutosaveMs = Number(window.api && window.api.autosaveDelayMs);
  const AUTOSAVE_MS = Number.isFinite(configuredAutosaveMs) && configuredAutosaveMs > 0
    ? configuredAutosaveMs
    : DEFAULT_AUTOSAVE_MS;

  function clearPendingAutosaveTimer() {
    if (!autosaveTimer) return false;
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    return true;
  }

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

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeHighlightTerms(terms) {
    if (!Array.isArray(terms)) return [];

    return Array.from(new Set(
      terms
        .filter((term) => typeof term === 'string')
        .map((term) => term.trim())
        .filter(Boolean)
        .sort((left, right) => right.length - left.length)
    ));
  }

  function findHighlightRanges(text, terms) {
    const source = String(text || '');
    const lowerSource = source.toLowerCase();
    const ranges = [];

    terms.forEach((term) => {
      const lowerTerm = term.toLowerCase();
      let searchIndex = 0;

      while (searchIndex < lowerSource.length) {
        const matchIndex = lowerSource.indexOf(lowerTerm, searchIndex);
        if (matchIndex === -1) break;

        const start = matchIndex;
        const end = matchIndex + lowerTerm.length;
        const overlapsExisting = ranges.some((range) => start < range.end && end > range.start);

        if (!overlapsExisting) {
          ranges.push({ start, end });
        }

        searchIndex = matchIndex + Math.max(lowerTerm.length, 1);
      }
    });

    return ranges.sort((left, right) => left.start - right.start);
  }

  function highlightSearchText(text, terms) {
    const source = String(text || '');
    const normalizedTerms = normalizeHighlightTerms(terms);
    if (!source || !normalizedTerms.length) {
      return escapeHtml(source);
    }

    const ranges = findHighlightRanges(source, normalizedTerms);
    if (!ranges.length) {
      return escapeHtml(source);
    }

    let cursor = 0;
    let html = '';

    ranges.forEach((range) => {
      if (range.start > cursor) {
        html += escapeHtml(source.slice(cursor, range.start));
      }

      html += `<mark class="search-result-highlight">${escapeHtml(source.slice(range.start, range.end))}</mark>`;
      cursor = range.end;
    });

    if (cursor < source.length) {
      html += escapeHtml(source.slice(cursor));
    }

    return html;
  }

  function normalizeFenceLanguage(language) {
    if (!language || typeof language !== 'string') return '';

    const normalized = language.trim().split(/\s+/)[0].toLowerCase();
    const aliases = {
      'c#': 'csharp',
      shellscript: 'bash',
      zsh: 'bash',
      console: 'shell',
      pwsh: 'powershell'
    };

    return aliases[normalized] || normalized;
  }

  function isEmbeddedImage(source) {
    return /^data:image\//i.test(source);
  }

  function createMdInstance() {
    if (!window.markdownit) return null;

    const instance = window.markdownit({
      html:false,
      linkify:true,
      typographer:true
    });

    instance.core.ruler.push('source_line_attrs', (state) => {
      for (const token of state.tokens) {
        if (!token || !token.block || !Array.isArray(token.map)) continue;
        const [startLine, endLine] = token.map;
        if (!Number.isFinite(startLine) || !Number.isFinite(endLine)) continue;
        token.attrSet('data-source-line', String(startLine + 1));
        token.attrSet('data-source-line-end', String(endLine));
      }
    });

    // The browser starts loading an image as soon as it has a src, so note
    // images carry their address separately until fixAttachmentImages checks it.
    const renderImage = instance.renderer.rules.image;
    instance.renderer.rules.image = (tokens, idx, options, env, self) => {
      const token = tokens[idx];
      const source = token.attrGet('src') || '';
      if (!isEmbeddedImage(source)) {
        token.attrs = token.attrs.filter(([name]) => name !== 'src');
        token.attrSet('data-note-src', source);
      }
      return renderImage(tokens, idx, options, env, self);
    };

    return instance;
  }
  let mdInstance = createMdInstance();
  if (!mdInstance) {
    log('ERROR: markdown-it not loaded!');
  } else {
    log('markdown-it loaded successfully');
  }

  async function loadNotes(options = {}){ // Populate note list using linkStats
    const revision = options.revision ?? beginStateRevision();
    logNavigationState('loadNotes:start', {
      revision,
      requestedPath: options.preferredPath || null,
      refreshOpenNote: options.refreshOpenNote === true
    });
    try {
      if(!window.api){ log('window.api missing'); return; }
      const res = await window.api.listNotes();
      if (!isActiveStateRevision(revision)) {
        logNavigationState('loadNotes:stale-after-listNotes', {
          revision,
          requestedPath: options.preferredPath || null
        });
        return null;
      }
      const rawNotes = Array.isArray(res) ? res : (res.notes || []);
      syncPinnedNotesStore(rawNotes);
      const notes = sortNotesByRecentViews(rawNotes);
      trace(`loadNotes: received ${notes.length} notes`);

      applyAuthoritativeLinkState(res.linkStats || {}, { clearBacklinks: !currentPath });
      allNotesCache = notes.map(n => n.slug);
      notesCache = notes;
      updateGlobalSlugToPath(Object.fromEntries(notes.map(n => [n.slug, n.path])));
      renderNoteListWithBadges(notes);
      refreshBacklinksPanel();
      logNavigationState('loadNotes:rendered', {
        revision,
        requestedPath: options.preferredPath || null,
        notesCount: notes.length
      });

      const requestedPath = options.preferredPath;
      if (requestedPath) {
        if (options.resetSidebarScroll !== false) {
          resetSidebarScroll();
        }
        logNavigationState('loadNotes:open-requested', {
          revision,
          requestedPath
        });
        await openNote(requestedPath, {
          revision,
          focusEditor: options.focusEditor === true,
          ...(options.openNoteOptions || {})
        });
        logNavigationState('loadNotes:open-requested-complete', {
          revision,
          requestedPath
        });
      } else if (options.refreshOpenNote && currentPath && !dirty) {
        if (Object.values(slugToPath).includes(currentPath)) {
          logNavigationState('loadNotes:refresh-open-note', {
            revision,
            requestedPath: currentPath
          });
          await openNote(currentPath, { revision });
        } else {
          logNavigationState('loadNotes:refresh-open-note-clearing-missing', {
            revision,
            requestedPath: currentPath
          });
          clearOpenNoteState();
        }
      } else if (currentPath && !Object.values(slugToPath).includes(currentPath)) {
        logNavigationState('loadNotes:clear-missing-current', {
          revision,
          requestedPath: currentPath
        });
        clearOpenNoteState();
      }

      logNavigationState('loadNotes:complete', {
        revision,
        requestedPath: options.preferredPath || null
      });
      return res;
    } catch(e){ log('loadNotes error: ' + e.message); }
    return null;
  }

  async function ensureHomeNoteOnStartup(options = {}) {
    const homeSlug = 'home';
    const homePattern = /^home(?:-\d+)?$/i;
    const autoCreatedHomeText = 'This is the home document and will be loaded at startup';
    const revision = options.revision ?? beginStateRevision();
    const res = options.skipLoad ? { notes: notesCache } : await loadNotes({ revision });
    if (!isActiveStateRevision(revision) || !res) return null;

    const notes = Array.isArray(res.notes) ? res.notes : [];
    const homeNote = notes.find(note => note && homePattern.test(String(note.slug || '')));
    if (homeNote && homeNote.path) {
      await openNote(homeNote.path, { revision, focusEditor: options.focusEditor === true });
      return homeNote.path;
    }

    const created = await window.api.createNote(homeSlug, autoCreatedHomeText);
    if (!isActiveStateRevision(revision) || !created) return null;
    applyAuthoritativeLinkState(created.linkStats, { clearBacklinks: !currentPath });
    await loadNotes({ revision });
    const createdPath = created.currentPath || created.path;
    if (createdPath) {
      await openNote(createdPath, { revision, focusEditor: options.focusEditor === true });
    }
    return createdPath || null;
  }

  async function restoreWorkspaceSession() {
    await loadNotes();
    let session = null;
    try { session = workspaceStore.get(currentCollectionKey); }
    catch (error) { log(error.message); }
    if (session && notesCache.some(note => note.path === session.path)) await openNote(session.path);
    else await ensureHomeNoteOnStartup({ skipLoad: true });
    await secondaryWorkspace.restore();
    return currentPath;
  }

  const previewScheduler = createLatestRenderScheduler({
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (handle) => cancelAnimationFrame(handle)
  });

  function schedulePreviewRender(options = {}) {
    const revision = options.revision ?? stateRevisionController.current;
    const expectedOpenRevision = options.openRevision ?? openRevision;
    const renderId = ++previewRenderSequence;

    previewScheduler.schedule(() => {
      Promise.resolve()
        .then(() => renderPreview({
          revision,
          openRevision: expectedOpenRevision,
          renderId
        }))
        .catch((error) => {
          log('schedulePreviewRender error: ' + error.message);
        });
    });
  }

  async function renderPreview(options = {}){
    if(!mdInstance) {
      log('renderPreview: markdown-it instance not available!');
      return;
    }

    const revision = options.revision ?? stateRevisionController.current;
    const expectedOpenRevision = options.openRevision ?? openRevision;
    const renderId = options.renderId ?? null;
    if (!isActivePreviewRender(revision, expectedOpenRevision, renderId)) return;
    
    const markdown = editorEl.value || '';
    const env = {};
    const renderAssessment = assessMarkdownRender(markdown, source => mdInstance.parse(source, env));
    if (!renderAssessment.allowed) {
      const warning = document.createElement('div');
      warning.className = 'preview-limit-warning';
      warning.textContent = `Preview paused: ${renderAssessment.reasons.join('; ')}.`;
      previewEl.replaceChildren(warning);
      return;
    }
    trace('renderPreview: start');
    
    // Check if there are image references in the markdown
    const imageMatches = markdown.match(/!\[([^\]]*)\]\(([^)]+)\)/g);
    if (imageMatches) {
    }
    
    const html = mdInstance.renderer.render(renderAssessment.tokens, mdInstance.options, env);
    if (!isActivePreviewRender(revision, expectedOpenRevision, renderId)) return;

    const stagedPreviewEl = document.createElement('div');
    stagedPreviewEl.innerHTML = html;

    await applySyntaxHighlighting(stagedPreviewEl);
    if (!isActivePreviewRender(revision, expectedOpenRevision, renderId)) return;
    await renderMermaidDiagrams(stagedPreviewEl);
    if (!isActivePreviewRender(revision, expectedOpenRevision, renderId)) return;
    enhanceTaskLists(stagedPreviewEl);
    enhancePreviewLinks(stagedPreviewEl);
    await fixAttachmentImages(stagedPreviewEl);
    if (!isActivePreviewRender(revision, expectedOpenRevision, renderId)) return;
    previewEl.replaceChildren(...Array.from(stagedPreviewEl.childNodes));
    buildPreviewLineAnchors(previewEl);
    activePreviewHighlightLine = null;
    activePreviewHighlightElements = [];
    updatePreviewActiveLineHighlight();
    bindPreviewScrollSyncObservers(previewEl);
    syncPreviewToEditor();
    updateScrollDiagnostics('render');
  }

  async function applySyntaxHighlighting(rootEl = previewEl) {
    if (!rootEl || !window.api) return;

    const codeBlocks = Array.from(rootEl.querySelectorAll('pre code'));
    log(`highlight: found ${codeBlocks.length} code blocks`);
    const requests = codeBlocks.map(codeEl => {
      const languageClass = Array.from(codeEl.classList).find(cls => cls.startsWith('language-'));
      const language = normalizeFenceLanguage(languageClass ? languageClass.slice('language-'.length) : '');
      return { code: codeEl.textContent || '', language, skip: language === 'mermaid' };
    });
    const batchResults = window.api.highlightCodeBatch
      ? await withTimeout(window.api.highlightCodeBatch(requests), 5000, 'Syntax highlighting timed out')
      : [];
    for (let index = 0; index < codeBlocks.length; index += 1) {
      const codeEl = codeBlocks[index];
      const preEl = codeEl.closest('pre');
      const languageClass = Array.from(codeEl.classList).find(cls => cls.startsWith('language-'));
      const requestedLanguage = normalizeFenceLanguage(languageClass ? languageClass.slice('language-'.length) : '');
      if (requestedLanguage === 'mermaid') continue;
      const code = codeEl.textContent || '';
      codeEl.dataset.copyText = code.replace(/\r?\n$/, '');
      if (preEl) {
        preEl.classList.add('code-block');
        ensureCodeBlockToolbar(preEl, codeEl, requestedLanguage);
      }

      let highlighted = batchResults[index] || null;
      if (requestedLanguage && window.api.highlightCode) {
        highlighted = await Promise.resolve(window.api.highlightCode(code, requestedLanguage));
      }

      if (!highlighted && window.api.highlightAuto) {
        highlighted = await Promise.resolve(window.api.highlightAuto(code));
      }

      codeEl.classList.add('hljs');
      if (!highlighted || !highlighted.value) {
        log(`highlight: fallback plain text; requested=${requestedLanguage || 'auto'} length=${code.length}`);
        codeEl.innerHTML = escapeHtml(code);
        applyCodeLineSourceAnchors(codeEl, code);
        continue;
      }

      log(`highlight: success; requested=${requestedLanguage || 'auto'} detected=${highlighted.language || 'none'} html=${highlighted.value.includes('hljs-')}`);
      if (highlighted.language && !codeEl.classList.contains(`language-${highlighted.language}`)) {
        codeEl.classList.add(`language-${highlighted.language}`);
      }
      codeEl.innerHTML = highlighted.value;
      applyCodeLineSourceAnchors(codeEl, code);
    }
  }

  let mermaidRenderCounter = 0;

  function getMermaidRenderSandbox() {
    let sandboxEl = document.getElementById('mermaidRenderSandbox');
    if (sandboxEl) return sandboxEl;

    sandboxEl = document.createElement('div');
    sandboxEl.id = 'mermaidRenderSandbox';
    sandboxEl.setAttribute('aria-hidden', 'true');
    sandboxEl.style.cssText = [
      'position:fixed',
      'left:-10000px',
      'top:0',
      'width:1px',
      'height:1px',
      'overflow:hidden',
      'visibility:hidden',
      'pointer-events:none',
      'contain:size layout style'
    ].join(';');
    document.body.appendChild(sandboxEl);
    return sandboxEl;
  }

  function removeMermaidRenderArtifacts(diagramId, rootEl = document) {
    if (!diagramId) return;
    const selectors = [
      `#${CSS.escape(diagramId)}`,
      `#${CSS.escape(`d${diagramId}`)}`,
      `#${CSS.escape(`i${diagramId}`)}`
    ];
    for (const selector of selectors) {
      rootEl.querySelectorAll(selector).forEach((node) => node.remove());
    }
  }

  function getMermaidErrorMessage(error) {
    const rawMessage = error?.str || error?.message || String(error || 'Invalid Mermaid syntax');
    return String(rawMessage).split('\n').slice(0, 8).join('\n');
  }

  function renderMermaidError(containerEl, error) {
    containerEl.classList.add('mermaid-diagram-error');
    const titleEl = document.createElement('div');
    titleEl.className = 'mermaid-diagram-error-title';
    titleEl.textContent = 'Mermaid syntax is incomplete';
    const detailEl = document.createElement('pre');
    detailEl.textContent = getMermaidErrorMessage(error);
    containerEl.replaceChildren(titleEl, detailEl);
  }

  async function renderMermaidDiagrams(rootEl = previewEl) {
    if (!rootEl || !mermaid) return;

    const codeBlocks = rootEl.querySelectorAll('pre > code.language-mermaid');
    for (const codeEl of codeBlocks) {
      const preEl = codeEl.closest('pre');
      const source = codeEl.textContent || '';
      const sourceLine = codeEl.getAttribute('data-source-line') || preEl?.getAttribute('data-source-line') || '';
      const sourceLineEnd = codeEl.getAttribute('data-source-line-end') || preEl?.getAttribute('data-source-line-end') || '';
      const containerEl = document.createElement('div');
      containerEl.className = 'mermaid-diagram';
      if (sourceLine) containerEl.setAttribute('data-source-line', sourceLine);
      if (sourceLineEnd) containerEl.setAttribute('data-source-line-end', sourceLineEnd);

      try {
        const diagramId = `mermaid-diagram-${Date.now()}-${++mermaidRenderCounter}`;
        try {
          await withTimeout(mermaid.parse(source), 3000, 'Mermaid parse timed out');
        } catch (error) {
          renderMermaidError(containerEl, error);
          if (preEl) preEl.replaceWith(containerEl);
          continue;
        }
        const renderSandboxEl = getMermaidRenderSandbox();
        let renderResult = null;
        try {
          renderResult = await withTimeout(
            mermaid.render(diagramId, source, renderSandboxEl),
            5000,
            'Mermaid render timed out'
          );
        } finally {
          removeMermaidRenderArtifacts(diagramId, renderSandboxEl);
        }
        const { svg, bindFunctions } = renderResult;
        containerEl.innerHTML = svg;
        if (typeof bindFunctions === 'function') {
          bindFunctions(containerEl);
        }
      } catch (error) {
        renderMermaidError(containerEl, error);
        log(`mermaid render error: ${getMermaidErrorMessage(error)}`);
      }

      if (preEl) {
        preEl.replaceWith(containerEl);
      }
    }
  }

  function applyCodeLineSourceAnchors(codeEl, sourceCode) {
    if (!codeEl) return;

    const fenceStartLine = Number.parseInt(codeEl.getAttribute('data-source-line') || '', 10);
    if (!Number.isFinite(fenceStartLine)) return;

    const sourceLines = String(sourceCode || '').split('\n');
    if (sourceLines.length && sourceLines[sourceLines.length - 1] === '') {
      sourceLines.pop();
    }
    if (!sourceLines.length) return;

    const template = document.createElement('template');
    template.innerHTML = codeEl.innerHTML;

    const lineWrappers = [];
    let currentLineNumber = fenceStartLine + 1;
    let currentLineEl = createCodeLineWrapper(currentLineNumber);
    lineWrappers.push(currentLineEl);

    let openTargetStack = [currentLineEl];
    const openSourceStack = [];

    function startNewLine() {
      currentLineNumber += 1;
      currentLineEl = createCodeLineWrapper(currentLineNumber);
      lineWrappers.push(currentLineEl);
      openTargetStack = [currentLineEl];
      for (const sourceEl of openSourceStack) {
        const clone = sourceEl.cloneNode(false);
        openTargetStack[openTargetStack.length - 1].appendChild(clone);
        openTargetStack.push(clone);
      }
    }

    function appendText(value) {
      if (!value) return;
      openTargetStack[openTargetStack.length - 1].appendChild(document.createTextNode(value));
    }

    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const parts = node.nodeValue.split('\n');
        for (let i = 0; i < parts.length; i += 1) {
          appendText(parts[i]);
          if (i < parts.length - 1) {
            startNewLine();
          }
        }
        return;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) return;

      const clone = node.cloneNode(false);
      openTargetStack[openTargetStack.length - 1].appendChild(clone);
      openSourceStack.push(node);
      openTargetStack.push(clone);
      for (const child of Array.from(node.childNodes)) {
        walk(child);
      }
      openTargetStack.pop();
      openSourceStack.pop();
    }

    for (const child of Array.from(template.content.childNodes)) {
      walk(child);
    }

    while (lineWrappers.length > sourceLines.length) {
      lineWrappers.pop();
    }

    lineWrappers.forEach((lineEl) => {
      if (!lineEl.textContent && !lineEl.children.length) {
        lineEl.appendChild(document.createTextNode('\u200b'));
      }
    });

    codeEl.replaceChildren(...lineWrappers);
  }

  function createCodeLineWrapper(sourceLine) {
    const lineEl = document.createElement('span');
    lineEl.className = 'code-line';
    lineEl.setAttribute('data-source-line', String(sourceLine));
    lineEl.setAttribute('data-source-line-end', String(sourceLine));
    return lineEl;
  }

  function getCodeBlockCopyText(codeEl) {
    if (!codeEl) return '';
    if (Object.prototype.hasOwnProperty.call(codeEl.dataset || {}, 'copyText')) {
      return codeEl.dataset.copyText;
    }
    const lineEls = Array.from(codeEl.querySelectorAll(':scope > .code-line'));
    if (lineEls.length) {
      return lineEls.map((lineEl) => lineEl.textContent || '').join('\n');
    }
    return codeEl.textContent || '';
  }

  function ensureCodeBlockToolbar(preEl, codeEl, requestedLanguage) {
    if (!preEl) return;

    let toolbarEl = preEl.querySelector('.code-block-toolbar');
    if (!toolbarEl) {
      toolbarEl = document.createElement('div');
      toolbarEl.className = 'code-block-toolbar';

      const languageEl = document.createElement('span');
      languageEl.className = 'code-block-language';
      toolbarEl.appendChild(languageEl);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-code-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', async () => {
        try {
          await window.api.copyText(getCodeBlockCopyText(codeEl));
          copyBtn.textContent = 'Copied';
          copyBtn.classList.add('copied');
          setTimeout(() => {
            copyBtn.textContent = 'Copy';
            copyBtn.classList.remove('copied');
          }, 1200);
        } catch (error) {
          log(`copy code error: ${error.message}`);
          copyBtn.textContent = 'Copy failed';
          setTimeout(() => {
            copyBtn.textContent = 'Copy';
          }, 1200);
        }
      });
      toolbarEl.appendChild(copyBtn);
      preEl.appendChild(toolbarEl);
    }

    const languageEl = toolbarEl.querySelector('.code-block-language');
    if (languageEl) {
      languageEl.textContent = requestedLanguage || 'code';
    }
  }

  const IMAGE_ATTACHMENT_EXTENSIONS = new Set([
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif'
  ]);

  function isRelativeAttachmentPath(value) {
    return typeof value === 'string' && value.startsWith('data/attachments/');
  }

  function isImageAttachmentPath(value) {
    if (typeof value !== 'string') return false;
    const cleanValue = value.split(/[?#]/, 1)[0].toLowerCase();
    const extIndex = cleanValue.lastIndexOf('.');
    if (extIndex < 0) return false;
    return IMAGE_ATTACHMENT_EXTENSIONS.has(cleanValue.slice(extIndex));
  }

  function isRelativeMarkdownFileLink(value) {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (!trimmed || trimmed.startsWith('#')) return false;
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//')) return false;
    return true;
  }

  async function openNativeAttachment(relPath) {
    if (!isRelativeAttachmentPath(relPath) || !window.api?.openAttachment) return false;
    return window.api.openAttachment(relPath);
  }

  function createAttachmentOpenButton(relPath, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label || relPath.split('/').pop() || 'Open attachment';
    button.title = 'Open attachment';
    button.dataset.attachmentPath = relPath;
    button.style.cssText = 'display:inline-flex; align-items:center; gap:6px; border:1px solid #bbb; background:#fff; padding:4px 8px; cursor:pointer; font-size:12px; border-radius:4px; margin:8px 0;';
    button.addEventListener('click', async () => {
      await openNativeAttachment(relPath);
    });
    return button;
  }

  function setAttachmentsOpen(isOpen) {
    attachmentsOpen = Boolean(isOpen);
    const toggle = document.getElementById('attachments-toggle');
    const panel = document.getElementById('attachments-panel');
    if (toggle) {
      toggle.setAttribute('aria-expanded', attachmentsOpen ? 'true' : 'false');
    }
    if (panel) {
      panel.classList.toggle('open', attachmentsOpen);
    }
  }

  function renderAttachmentsPanel(list, options = {}) {
    if (!attachmentsEl) return;
    const items = Array.isArray(list) ? list : [];
    const message = typeof options.message === 'string' ? options.message : '';
    attachmentsEl.innerHTML = '';

    const toggle = document.createElement('button');
    toggle.id = 'attachments-toggle';
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', 'attachments-panel');
    toggle.textContent = items.length ? `Attachments (${items.length})` : 'Attachments';
    toggle.disabled = !currentPath || Boolean(currentVirtualNote && currentVirtualNote.editable === false);
    toggle.addEventListener('click', () => {
      setAttachmentsOpen(!attachmentsOpen);
    });
    attachmentsEl.appendChild(toggle);

    const panel = document.createElement('div');
    panel.id = 'attachments-panel';
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', 'Attachments list');

    if (currentPath && !(currentVirtualNote && currentVirtualNote.editable === false)) {
      const attachAction = document.createElement('button');
      attachAction.type = 'button';
      attachAction.className = 'attachment-pill';
      attachAction.textContent = 'Attach File…';
      attachAction.addEventListener('click', () => {
        setAttachmentsOpen(false);
        filePicker.click();
      });
      panel.appendChild(attachAction);
    }

    if (message) {
      const status = document.createElement('span');
      status.className = 'attachments-empty';
      status.textContent = message;
      panel.appendChild(status);
    } else if (!items.length) {
      const empty = document.createElement('span');
      empty.className = 'attachments-empty';
      empty.textContent = 'None';
      panel.appendChild(empty);
    } else {
      items.forEach(att => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'attachment-pill';
        pill.textContent = att.name;
        pill.title = 'Open attachment';
        pill.addEventListener('click', async () => {
          setAttachmentsOpen(false);
          await openNativeAttachment(att.path);
        });
        panel.appendChild(pill);
      });
    }

    attachmentsEl.appendChild(panel);
    setAttachmentsOpen(items.length > 0 && attachmentsOpen);
  }

  function replaceNonImageAttachmentImage(img) {
    if (!img) return false;
    const src = img.dataset.noteSrc;
    if (!isRelativeAttachmentPath(src) || isImageAttachmentPath(src)) return false;

    const alt = (img.getAttribute('alt') || '').trim();
    const label = alt || src.split('/').pop() || 'Open attachment';
    const button = createAttachmentOpenButton(src, label);
    img.replaceWith(button);
    return true;
  }

  async function openNote(relPath, options = {}){ // Load a note into editor
    if (movingNote) return null;
    if (secondaryWorkspace.getPath() === relPath && !await secondaryWorkspace.close()) return null;
    const protectsCurrentBuffer =
      relPath === currentPath &&
      (dirty || saveConflictState) &&
      options.forceReload !== true;
    if (protectsCurrentBuffer) {
      if (options.focusEditor && !editorEl.disabled) {
        requestAnimationFrame(() => {
          if (currentPath === relPath && !editorEl.disabled && newNoteModal?.style.display !== 'block') {
            window.focus();
            editorEl.focus({ preventScroll: true });
          }
        });
      }
      return;
    }
    if (options.skipPendingSave !== true) {
      const persisted = await persistDirtyEditorStateBeforeNavigation(relPath);
      if (!persisted) return;
    }
    const revision = options.revision ?? beginStateRevision();
    const myOpenRevision = ++openRevision;
    rememberEditorPosition();
    logNavigationState('openNote:start', {
      relPath,
      revision,
      myOpenRevision,
      searchQuery: options.searchQuery || null,
      jumpTarget: options.jumpTarget || null,
      focusEditor: options.focusEditor === true
    });
    try {
      trace(`openNote: loading ${relPath}`);
      const preserveEditorSelection =
        options.preserveEditorSelection !== false &&
        relPath === currentPath &&
        isEditorFocused() &&
        !options.searchQuery;
      const previousSelection = preserveEditorSelection ? captureEditorSelectionState() : null;
      const isDifferentNote = relPath !== currentPath;
      const note = await window.api.readNote(relPath);
      if (!isActiveStateRevision(revision) || myOpenRevision !== openRevision) {
        logNavigationState('openNote:stale-after-read', {
          relPath,
          revision,
          myOpenRevision,
          activeRevision: stateRevisionController.current,
          activeOpenRevision: openRevision
        });
        return;
      }
      syncNoteNavigationTrail(relPath, options);
      if (isDifferentNote) {
        setPaneMode('dual');
      }
      updateGlobalCurrentPath(relPath);
      positionCollection = currentCollectionKey;
      currentVirtualNote = note.virtual || null;
      updateCurrentNoteFreshness(note.freshness || null);
      updateHistoryButtonState();
      setPendingExternalChange(null);
      setSaveConflictState(null);
      editorEl.replaceDocument(note.content, { resetHistory: true });
      const isEditable = !(currentVirtualNote && currentVirtualNote.editable === false);
      editorEl.disabled = !isEditable;
      if (attachBtn) attachBtn.disabled = !isEditable;
      if (historyBtn) historyBtn.disabled = !isEditable;
      renameBtn.disabled = !isEditable;
      deleteBtn.disabled = !isEditable;
      const openedTitle = (note.metadata && note.metadata.title) || relPath.split('/').pop().replace(/\.md$/,'');
      noteTitleEl.textContent = openedTitle;
      updateCurrentNoteBaseSnapshot({
        path: relPath,
        title: openedTitle,
        content: note.content || '',
        freshness: note.freshness || null
      });
      updateGlobalDirty(false);
      saveBtn.disabled = true;
      setAutosaveStatus(isEditable ? 'Idle' : 'Derived view', { allowConflictOverride: !isEditable });
      editorEl.scrollTop = 0;
      previewEl.scrollTop = 0;
      schedulePreviewRender({ revision, openRevision: myOpenRevision });
      scheduleEditorAlignmentLog(`open-note:${relPath}`);
      if (findBar && findBar.style.display === 'flex') {
        refreshFindMatches();
      }
      const appliedJumpTarget = applyJumpTargetSelection(note.content, options.jumpTarget);
      let restoredPosition = null;
      const searchOffset = appliedJumpTarget ? -1 : locateSearchOffset(note.content, options.searchQuery);
      if (appliedJumpTarget) {
        // Explicit navigation destinations take precedence over remembered positions.
      } else if (searchOffset >= 0) {
        const selectionLength = String(options.searchQuery || '').trim().length || 0;
        editorEl.setSelectionRange(searchOffset, searchOffset + selectionLength);
        scrollEditorToOffset(searchOffset, { selectionEnd: searchOffset + selectionLength });
      } else if (preserveEditorSelection) {
        restoredPosition = previousSelection;
        restoreEditorSelectionState(previousSelection);
      } else {
        let storedPosition = null;
        try { storedPosition = workspaceStore.get(currentCollectionKey, relPath); }
        catch (error) { log(error.message); }
        if (storedPosition) {
          restoredPosition = storedPosition.position;
          restoreEditorSelectionState(storedPosition.position);
        }
        else editorEl.setSelectionRange(0, 0);
        syncPreviewToEditor();
      }

      if (options.focusEditor && isEditable) {
        requestAnimationFrame(() => {
          if (currentPath === relPath && !editorEl.disabled && newNoteModal?.style.display !== 'block') {
            window.focus();
            editorEl.focus({ preventScroll: true });
            const selectionStart = editorEl.selectionStart;
            const selectionEnd = editorEl.selectionEnd;
            editorEl.setSelectionRange(selectionStart, selectionEnd, { scrollIntoView: false });
          }
        });
      }
      
      await refreshAttachments();
      if (restoredPosition) {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (!isActiveStateRevision(revision) || myOpenRevision !== openRevision) return;
        scrollSyncState.pending = null;
        scrollSyncState.suppressPreview = true;
        restoreEditorSelectionState(restoredPosition);
        requestAnimationFrame(() => { scrollSyncState.suppressPreview = false; });
        syncPreviewToEditor();
      }
      refreshBacklinksPanel();
      markNoteViewed(relPath);
      rememberEditorPosition();
      logNavigationState('openNote:complete', {
        relPath,
        revision,
        myOpenRevision
      });
    } catch(e){ log('openNote error: ' + e.message); }
  }

  function scheduleAutosave(){ // Debounced autosave timer
    if(!currentPath || (currentVirtualNote && currentVirtualNote.editable === false) || saveConflictState) return;
    clearPendingAutosaveTimer();
    autosaveTimer = setTimeout(runAutosave, AUTOSAVE_MS);
  }

  function isSaveConflictResult(result) {
    return Boolean(result && result.conflict === true);
  }

  function applySuccessfulSaveResult(result, options = {}) {
    applyAuthoritativeLinkState(result.linkStats, { currentPath: result.currentPath ?? currentPath });
    updateCurrentNoteFreshness(result.freshness || currentNoteFreshness);
    updateCurrentNoteBaseSnapshot({
      path: result.currentPath ?? currentPath,
      title: noteTitleEl.textContent || '',
      content: options.savedContent != null ? options.savedContent : editorEl.value,
      freshness: result.freshness || currentNoteFreshness
    });
    setPendingExternalChange(null);
    setSaveConflictState(null);
    updateGlobalDirty(false);
    saveBtn.disabled = true;
    setAutosaveStatus(options.statusText || 'Saved', { allowConflictOverride: true });
  }

  function handleSaveConflict(result, options = {}) {
    setPendingExternalChange(pendingExternalChange || {
      relPath: result.currentPath || currentPath,
      reason: 'save-conflict',
      detectedAt: new Date().toISOString()
    });
    setSaveConflictState(result);
    setAutosaveStatus(options.statusText || 'Conflict detected', { allowConflictOverride: true });
    saveBtn.disabled = false;
    updateGlobalDirty(true, { touchEditedAt: false });
    log(`Save conflict for ${result.currentPath || currentPath}: ${result.message || 'Note changed on disk since it was loaded'}`);
    void openConflictRecoveryModal({
      source: 'save-conflict',
      conflictResult: result
    });
  }

  async function performSave(options = {}) {
    if (!currentPath) return { ok: false, skipped: true };

    const requestedPath = currentPath;
    const requestedBody = editorEl.value;
    const shouldReuseInFlightSave = options.reuseInFlightSave !== false;

    if (options.cancelPendingAutosave !== false) {
      clearPendingAutosaveTimer();
    }

    if (
      shouldReuseInFlightSave &&
      inFlightSaveRequest &&
      inFlightSaveRequest.path === requestedPath &&
      inFlightSaveRequest.body === requestedBody
    ) {
      const reusedOutcome = await inFlightSaveRequest.promise;
      if (reusedOutcome && reusedOutcome.ok && options.traceMessage) {
        trace(options.traceMessage);
      }
      return reusedOutcome;
    }

    const revision = beginStateRevision();
    const savePromise = (async () => {
      const result = await window.api.saveNote(currentPath, requestedBody, {
        expectedFreshness: currentNoteFreshness,
        saveReason: options.saveReason || 'manual'
      });

      if (result && result.ok) {
        if (!isActiveStateRevision(revision)) {
          if (currentPath === requestedPath) {
            updateCurrentNoteFreshness(result.freshness || currentNoteFreshness);
            updateCurrentNoteBaseSnapshot({
              path: requestedPath,
              title: noteTitleEl.textContent || '',
              content: requestedBody,
              freshness: result.freshness || currentNoteFreshness
            });
            setPendingExternalChange(null);
            setSaveConflictState(null);
            saveBtn.disabled = false;
            setAutosaveStatus('Editing...', { allowConflictOverride: true });
          }
          return { ok: false, stale: true, result };
        }
        applySuccessfulSaveResult(result, {
          ...options,
          savedContent: requestedBody
        });
        if (options.traceMessage) {
          trace(options.traceMessage);
        }
        return { ok: true, result };
      }

      if (isSaveConflictResult(result)) {
        if (!isActiveStateRevision(revision) && currentPath !== requestedPath) {
          return { ok: false, stale: true, result };
        }
        handleSaveConflict(result, options);
        return { ok: false, conflict: true, result };
      }

      if (!isActiveStateRevision(revision)) {
        return { ok: false, stale: true, result };
      }

      throw new Error((result && result.error) || 'Save failed');
    })();

    inFlightSaveRequest = {
      path: requestedPath,
      body: requestedBody,
      promise: savePromise
    };

    try {
      return await savePromise;
    } finally {
      if (inFlightSaveRequest && inFlightSaveRequest.promise === savePromise) {
        inFlightSaveRequest = null;
      }
    }
  }

  async function runAutosave(){
    if(!dirty || !currentPath || (currentVirtualNote && currentVirtualNote.editable === false) || saveConflictState) return;
    autosaveTimer = null;
    setAutosaveStatus('Saving...');
    
    try {
      trace(`runAutosave: saving ${currentPath}`);
      await performSave({ statusText: 'Saved', cancelPendingAutosave: false, saveReason: 'autosave' });
    } catch(e){ 
      setAutosaveStatus('Autosave failed', { allowConflictOverride: true });
      log('autosave error: '+e.message); 
    }
  }



  editorEl.addEventListener('input', (event) => {
    if (!event.codemirrorSynthetic && event.target !== editorEl) return;
    if(editorEl.disabled) return;
    
    beginStateRevision();
    updateGlobalDirty(true);
    saveBtn.disabled = false;
    setAutosaveStatus('Editing...', { allowConflictOverride: true });
    trace('Input event: rendering preview and scheduling autosave');
    renderPreview(); // async but no need to await in input handler
    scheduleAutosave();
    handleLinkSuggestion();
    refreshFindMatches({ preserveIndex: true, updateSelection: !isEditorFocused() });
  });

  if (openSearchBtn) {
    openSearchBtn.addEventListener('click', () => {
      openGlobalSearchModal();
    });
  }

  if (openNewNoteBtn) {
    openNewNoteBtn.addEventListener('click', () => {
      showNewNoteModal();
    });
  }

  if (historyBtn) {
    historyBtn.addEventListener('click', () => {
      openNoteHistoryModal();
    });
  }

  if (noteStateIndicator) {
    noteStateIndicator.addEventListener('click', () => {
      if (!saveConflictState && !pendingExternalChange) return;
      void openConflictRecoveryModal({
        source: saveConflictState ? 'save-conflict' : 'external-change'
      });
    });
  }

  if (sidebarCollapseBtn) {
    sidebarCollapseBtn.addEventListener('click', () => {
      toggleSidebarCollapsed(true);
    });
  }

  if (sidebarRestoreBtn) {
    sidebarRestoreBtn.addEventListener('click', () => {
      toggleSidebarCollapsed(false);
    });
  }

  if (toggleWrapBtn) {
    toggleWrapBtn.addEventListener('click', () => {
      toggleEditorWrap();
      editorEl.focus({ preventScroll: true });
    });
  }

  if (toggleLineNumbersBtn) {
    toggleLineNumbersBtn.addEventListener('click', () => {
      toggleEditorLineNumbers();
      editorEl.focus({ preventScroll: true });
    });
  }

  async function createNoteWithTitle(title) {
    const trimmedTitle = String(title || '').trim();
    if (!trimmedTitle) {
      log('No title');
      return false;
    }

    try {
      logNavigationState('createNoteWithTitle:start', {
        title: trimmedTitle
      });
      const created = await window.api.createNote(trimmedTitle);
      const createdPath = created.currentPath || created.path;
      const revision = beginStateRevision();
      logNavigationState('createNoteWithTitle:created', {
        title: trimmedTitle,
        createdPath,
        revision
      });
      markNoteViewed(createdPath);
      applyAuthoritativeLinkState(created.linkStats, { clearBacklinks: !currentPath });
      await loadNotes({
        revision,
        preferredPath: createdPath,
        focusEditor: true
      });
      logNavigationState('createNoteWithTitle:after-loadNotes', {
        title: trimmedTitle,
        createdPath,
        revision
      });
      log('Created note');
      return true;
    } catch(e){
      log('create note error: ' + e.message);
      return false;
    }
  }

  function showNewNoteModal() {
    if (!newNoteModal || !newNoteInput || !newNoteConfirmBtn || !newNoteCancelBtn) {
      log('New note modal elements not found');
      return;
    }

    let isSubmitting = false;
    newNoteInput.value = '';
    newNoteConfirmBtn.disabled = false;
    newNoteCancelBtn.disabled = false;
    newNoteModal.style.display = 'block';

    newNoteInput.focus();
    newNoteInput.select();

    const hideNewNoteModal = () => {
      newNoteModal.style.display = 'none';
      newNoteConfirmBtn.onclick = null;
      newNoteCancelBtn.onclick = null;
      newNoteModal.onclick = null;
      document.removeEventListener('keydown', handleKeyDown);
      newNoteInput.removeEventListener('keydown', handleInputKeyDown);
      newNoteConfirmBtn.removeEventListener('keydown', handleButtonKeyDown);
      newNoteCancelBtn.removeEventListener('keydown', handleButtonKeyDown);
    };

    const handleConfirm = async () => {
      if (isSubmitting) return;
      const title = String(newNoteInput.value || '').trim();
      if (!title) {
        log('No title');
        newNoteInput.focus();
        return;
      }

      isSubmitting = true;
      newNoteConfirmBtn.disabled = true;
      newNoteCancelBtn.disabled = true;
      hideNewNoteModal();
      await createNoteWithTitle(title);
    };

    const handleCancel = () => {
      if (isSubmitting) return;
      hideNewNoteModal();
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        handleCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleConfirm();
      }
    };

    const handleInputKeyDown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleConfirm();
      }
    };

    const handleButtonKeyDown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.click();
    };

    newNoteConfirmBtn.onclick = handleConfirm;
    newNoteCancelBtn.onclick = handleCancel;
    document.addEventListener('keydown', handleKeyDown);
    newNoteInput.addEventListener('keydown', handleInputKeyDown);
    newNoteConfirmBtn.addEventListener('keydown', handleButtonKeyDown);
    newNoteCancelBtn.addEventListener('keydown', handleButtonKeyDown);

    newNoteModal.onclick = (e) => {
      if (e.target === newNoteModal) {
        handleCancel();
      }
    };
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    if (typeof bytes !== 'number' || Number.isNaN(bytes)) return 'Missing';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function renderValidationSection(title, validation) {
    const isValid = !!(validation && validation.valid);
    const issues = [
      ...((validation && validation.errors) || []),
      ...((validation && validation.warnings) || []).map((warning) => `Warning: ${warning}`)
    ];

    return `
      <div class="diagnostics-section">
        <h4>${escapeHtml(title)}</h4>
        <span class="diagnostics-status ${isValid ? 'ok' : 'error'}">${isValid ? 'Healthy' : 'Needs attention'}</span>
        ${issues.length ? `<ul class="diagnostics-list">${issues.map((issue) => `<li>${escapeHtml(issue)}</li>`).join('')}</ul>` : ''}
      </div>
    `;
  }

  function renderIndexHealthSection(health) {
    const phase = health && health.phase ? health.phase : 'idle';
    const isHealthy = phase === 'ready' || phase === 'idle';
    const progress = health && health.progress && health.progress.total
      ? `${health.progress.processed}/${health.progress.total}`
      : 'None';
    const lastUpdated = health && health.lastUpdatedAt
      ? new Date(health.lastUpdatedAt).toLocaleString()
      : 'Unavailable';

    return `
      <div class="diagnostics-section">
        <h4>Live Index Health</h4>
        <span class="diagnostics-status ${isHealthy ? 'ok' : 'error'}">${escapeHtml(health && health.label ? health.label : 'Unknown')}</span>
        <table class="diagnostics-table">
          <tbody>
            <tr><th>Phase</th><td>${escapeHtml(phase)}</td><th>Busy</th><td>${health && health.busy ? 'Yes' : 'No'}</td></tr>
            <tr><th>Message</th><td colspan="3">${escapeHtml(health && health.message ? health.message : 'No status available')}</td></tr>
            <tr><th>Progress</th><td>${escapeHtml(progress)}</td><th>Updated</th><td>${escapeHtml(lastUpdated)}</td></tr>
          </tbody>
        </table>
      </div>
    `;
  }

  function renderDiagnostics(data) {
    if (!diagnosticsCollection || !diagnosticsContent) return;
    const notes = data.notes || {};
    const indexes = data.indexes || {};
    const files = Array.isArray(data.files) ? data.files : [];
    const appVersion = data.appVersion || 'Unknown';

    diagnosticsCollection.textContent = data.collectionRoot || 'Current collection';
    diagnosticsContent.innerHTML = `
      <div class="diagnostics-grid">
        <div class="diagnostics-stat"><div class="diagnostics-stat-label">Version</div><div class="diagnostics-stat-value">${escapeHtml(appVersion)}</div></div>
        <div class="diagnostics-stat"><div class="diagnostics-stat-label">Markdown Notes</div><div class="diagnostics-stat-value">${notes.markdownFiles ?? 0}</div></div>
        <div class="diagnostics-stat"><div class="diagnostics-stat-label">Indexed Notes</div><div class="diagnostics-stat-value">${notes.indexedNotes ?? 0}</div></div>
        <div class="diagnostics-stat"><div class="diagnostics-stat-label">Inbound Links</div><div class="diagnostics-stat-value">${indexes.totalInboundLinks ?? 0}</div></div>
        <div class="diagnostics-stat"><div class="diagnostics-stat-label">Outbound Links</div><div class="diagnostics-stat-value">${indexes.totalOutboundLinks ?? 0}</div></div>
        <div class="diagnostics-stat"><div class="diagnostics-stat-label">Tasks</div><div class="diagnostics-stat-value">${notes.totalTasks ?? 0}</div></div>
        <div class="diagnostics-stat"><div class="diagnostics-stat-label">Incomplete Tasks</div><div class="diagnostics-stat-value">${notes.incompleteTasks ?? 0}</div></div>
      </div>
      <div class="diagnostics-section">
        <h4>Index Summary</h4>
        <table class="diagnostics-table">
          <tbody>
            <tr><th>Title entries</th><td>${indexes.titleEntries ?? 0}</td><th>Token buckets</th><td>${indexes.tokenBuckets ?? 0}</td></tr>
            <tr><th>Forward link entries</th><td>${indexes.forwardLinkEntries ?? 0}</td><th>Backlink entries</th><td>${indexes.backLinkEntries ?? 0}</td></tr>
            <tr><th>Search documents</th><td>${indexes.searchDocuments ?? 0}</td><th>Search posting buckets</th><td>${indexes.searchPostingBuckets ?? 0}</td></tr>
            <tr><th>Search chunks</th><td>${indexes.searchChunks ?? 0}</td><th>Enrichment entries</th><td>${indexes.searchEnrichmentEntries ?? 0}</td></tr>
          </tbody>
        </table>
      </div>
      ${renderIndexHealthSection(currentIndexHealth)}
      ${renderValidationSection('Link Stats Validation', data.validation && data.validation.linkStats)}
      ${renderValidationSection('Link Graph Validation', data.validation && data.validation.linkGraph)}
      <div class="diagnostics-section">
        <h4>Index Files</h4>
        <table class="diagnostics-table">
          <thead>
            <tr><th>File</th><th>Size</th></tr>
          </thead>
          <tbody>
            ${files.map((file) => `<tr><td>${escapeHtml(file.name)}</td><td>${escapeHtml(formatBytes(file.bytes))}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  async function refreshDiagnostics() {
    if (!diagnosticsContent || !diagnosticsFeedback) return;
    diagnosticsFeedback.textContent = 'Loading diagnostics...';
    const [data, health] = await Promise.all([
      window.api.getDiagnostics(),
      window.api.getIndexHealth ? window.api.getIndexHealth() : Promise.resolve(null)
    ]);
    if (health && typeof health === 'object') {
      currentIndexHealth = health;
    }
    latestDiagnosticsData = data;
    renderDiagnostics(data);
    diagnosticsFeedback.textContent = data.generatedAt ? `Updated ${new Date(data.generatedAt).toLocaleString()}` : 'Diagnostics loaded';
  }

  function renderMarkdownReference() {
    if (!markdownReferenceContent) return;
    markdownReferenceContent.innerHTML = MARKDOWN_REFERENCE_SECTIONS.map((section) => `
      <section class="markdown-reference-section">
        <h4>${escapeHtml(section.title)}</h4>
        <p>${escapeHtml(section.description)}</p>
        <pre><code>${escapeHtml(section.example)}</code></pre>
      </section>
    `).join('') + renderFeatureReference();
  }

  function renderFeatureReference() {
    const sections = [
      ['Finding and organizing notes', [
        ['Search Notes — Ctrl+K', 'Search the current collection, including indexed PDF pages and recognized image text. Select a result to open its note or attachment.'],
        ['Search filters', 'Combine words with title:"Project Plan", tag:work, or task:incomplete. Tasks also accept complete, any, and none. Use created:YYYY-MM-DD or updated:YYYY-MM-DD for one day; created-after:, created-before:, updated-after:, and updated-before: set inclusive date limits. Filters can be combined.'],
        ['Save, edit, and delete searches', 'In Search Notes, save a query with a name. Select it to run it again against the current collection; Edit changes its name or query, and Delete removes the saved search. Saved searches also appear as Open Search: commands.'],
        ['Links and backlinks', 'Type [[ to choose a note link. Follow links in the preview; the backlinks bar lists notes that link to the current note.'],
        ['Pin / Unpin note', 'Use the pin beside a sidebar note to keep it near the top of the list. Home and Incomplete Tasks are always pinned.'],
        ['New Collection / Open Collection — Ctrl+O to open', 'Use the Collection menu to create or select a folder of Markdown notes. Recent Collections switches to a previously opened folder.'],
        ['Move Note to Other Collection', 'Choose another known collection from the Collection menu to move the current note.'],
        ['Import Logseq Notes', 'Choose a Logseq source using the Collection menu to import its notes into the current collection.'],
        ['Drop Markdown File', 'Drop a Markdown file into the app, then choose Create Note, Create and Open, or insert its contents at the drop position in the current note.']
      ]],
      ['Writing and workspace', [
        ['Rename / Delete / Save — Ctrl+S to save', 'Use the Note menu to rename or delete the current note, or save immediately. Editing also saves automatically; check the status beside the note title for pending edits or conflicts.'],
        ['Undo / Redo / Cut / Copy / Paste / Select All', 'Use the Edit menu or standard keyboard shortcuts to edit plain Markdown.'],
        ['Bold — Ctrl+B / Italic — Ctrl+I', 'Wrap selected text in Markdown emphasis markers.'],
        ['Add Checkbox to Line — Ctrl+Shift+L', 'Add Markdown task syntax to the selected line. Checkboxes in the preview update the note.'],
        ['Dual Pane / Source Only / Preview Only', 'Choose a View menu layout for Markdown source, rendered preview, or both.'],
        ['Second-note workspace', 'Open Second Note replaces the preview with another Markdown editor. Each note has independent edits and autosave. Close the second editor to return to the preview; the workspace and editing positions are restored when reopening the app.'],
        ['Templates and daily notes', 'Templates are ordinary notes named Template: Name. Insert Template expands {{title}}, {{date}}, and {{time}} at the caret. Open Today creates or reopens today’s note, using Template: Daily Note when available.'],
        ['Zoom / Full Screen / Minimize / Close', 'Use the View and Window menus to adjust the app window and reading size.']
      ]],
      ['Capture, attachments, and sharing', [
        ['Quick Capture — Ctrl+Shift+Space by default', 'While the app is running, open the capture window from another app. Write Markdown and save to Inbox or append to an existing note. Cancel keeps the draft for next time; saving returns to the previous app.'],
        ['Attachments — Ctrl+Shift+A', 'Use Note > Attachments to add a file to the current note. The Attachments button lists its files for opening.'],
        ['PDF and image search', 'Text PDFs and supported images are indexed locally in the background. Search results show matching PDF pages or image text; selecting one opens the attachment. Original files stay unchanged.'],
        ['Recognize Scanned PDFs', 'Open Attachment Indexing Status and choose Recognize Scanned PDFs to process scanned PDF attachments. English text recognition runs locally; its accuracy depends on scan quality. Review progress, no-text results, and errors here, and retry failed processing.'],
        ['Web capture review', 'Capture Web Excerpt lets you paste text and add its source title and URL. Capture Web Page can replace the excerpt with fetched page Markdown. Review and edit before creating a note; login-only and JavaScript-generated page content may be unavailable.'],
        ['Copy and export', 'Copy Note commands include current unsaved text. Export Note as HTML or PDF saves a portable document with supported local raster images. Internal references are identified in the document; remote images and SVG assets are not bundled, and Mermaid diagrams remain source text.']
      ]],
      ['Recovery and app tools', [
        ['Note History — Ctrl+Shift+H', 'Browse saved local revisions of the current note and restore a selected revision.'],
        ['Deleted Notes — Ctrl+Shift+Backspace', 'Browse and restore recently deleted notes. Clean Up Old removes entries outside the 30-day retention period.'],
        ['Diagnostics — Ctrl+R', 'Inspect collection and index health, check consistency, and rebuild indexes when needed.'],
        ['Toggle Debug Log — Ctrl+D / Developer Tools', 'Use the Help menu to show troubleshooting information.'],
        ['Check for Updates', 'Use the Help menu to look for a newer version on GitHub. The app also checks when it starts; turn that off with Help > Check for Updates at Startup. Checks send no note content.'],
        ['Start / Stop MCP Server', 'Enable or stop the local connection for an external AI client. Starting it shows the client configuration to copy.']
      ]]
    ];
    const renderList = items => `<dl>${items.map(([title, summary]) =>
      `<dt><strong>${escapeHtml(title)}</strong></dt><dd>${escapeHtml(summary)}</dd>`).join('')}</dl>`;
    const commands = getCommandPaletteDefinitions({ includeUnavailable: true })
      .filter(command => !command.id.startsWith('saved-search-'));
    return `
      <section class="markdown-reference-section" id="featureReference">
        <h3>Features and commands</h3>
        <p>Press Ctrl+P to open the command palette, type a command name, then press Enter. Use Up and Down to choose a result and Escape to close. Commands that need a note appear when an appropriate note is open. On macOS, use Cmd instead of Ctrl for app shortcuts.</p>
      </section>
      ${sections.map(([title, items]) => `<section class="markdown-reference-section"><h4>${escapeHtml(title)}</h4>${renderList(items)}</section>`).join('')}
      <section class="markdown-reference-section" id="commandReference">
        <h4>Command palette reference</h4>
        <p>All built-in palette commands are listed here, including those that require an editable note. Named saved searches add their own Open Search: commands.</p>
        ${renderList(commands.map(command => [command.title + (command.shortcut ? ` — ${command.shortcut}` : ''), command.snippet]))}
      </section>
    `;
  }

  function closeMarkdownReferenceModal() {
    if (!markdownReferenceModal) return;
    markdownReferenceModal.style.display = 'none';
    document.removeEventListener('keydown', handleMarkdownReferenceKeyDown);
  }

  function handleMarkdownReferenceKeyDown(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeMarkdownReferenceModal();
  }

  function openMarkdownReferenceModal() {
    if (!markdownReferenceModal) return;
    renderMarkdownReference();
    markdownReferenceModal.style.display = 'block';
    document.addEventListener('keydown', handleMarkdownReferenceKeyDown);
    if (markdownReferenceCloseBtn) {
      markdownReferenceCloseBtn.focus({ preventScroll: true });
    }
  }

  function buildMcpClientConfig(status) {
    const serverUrl = status && (status.sseUrl || status.mcpUrl || status.url);
    return JSON.stringify({
      mcpServers: {
        'notes-at-work': {
          type: 'sse',
          url: serverUrl || '',
          headers: status?.authToken
            ? { Authorization: `Bearer ${status.authToken}` }
            : undefined
        }
      }
    }, null, 2);
  }

  function closeMcpConfigModal() {
    if (!mcpConfigModal) return;
    mcpConfigModal.style.display = 'none';
    document.removeEventListener('keydown', handleMcpConfigKeyDown);
  }

  function handleMcpConfigKeyDown(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeMcpConfigModal();
  }

  function openMcpConfigModal(status) {
    if (!mcpConfigModal || !mcpConfigCode) return;
    const serverUrl = status && (status.sseUrl || status.mcpUrl || status.url);
    const configText = buildMcpClientConfig(status);

    mcpConfigCode.textContent = configText;
    mcpConfigCode.dataset.copyText = configText;
    if (mcpConfigSubtitle) {
      mcpConfigSubtitle.textContent = serverUrl
        ? `Add this to your MCP client config for ${serverUrl}.`
        : 'Add this to your MCP client config.';
    }
    if (mcpConfigFeedback) {
      mcpConfigFeedback.textContent = '';
    }

    mcpConfigModal.style.display = 'block';
    document.addEventListener('keydown', handleMcpConfigKeyDown);
    if (mcpConfigCopyBtn) {
      mcpConfigCopyBtn.textContent = 'Copy';
      mcpConfigCopyBtn.focus({ preventScroll: true });
    }
  }

  function setDiagnosticsBusy(isBusy, feedback = '') {
    diagnosticsBusy = isBusy;
    if (diagnosticsRefreshBtn) diagnosticsRefreshBtn.disabled = isBusy;
    if (diagnosticsRebuildBtn) diagnosticsRebuildBtn.disabled = isBusy;
    if (diagnosticsFeedback) diagnosticsFeedback.textContent = feedback;
  }

  function closeDiagnosticsModal() {
    if (!diagnosticsModal) return;
    diagnosticsModal.style.display = 'none';
    document.removeEventListener('keydown', handleDiagnosticsKeyDown);
    diagnosticsModal.onclick = null;
  }

  async function openDiagnosticsModal() {
    if (!diagnosticsModal) return;
    diagnosticsModal.style.display = 'block';
    diagnosticsModal.onclick = (event) => {
      if (event.target === diagnosticsModal && !diagnosticsBusy) {
        closeDiagnosticsModal();
      }
    };
    document.addEventListener('keydown', handleDiagnosticsKeyDown);
    await refreshDiagnostics();
  }

  async function rebuildIndexesFromDiagnostics() {
    try {
      setDiagnosticsBusy(true, 'Rebuilding indexes...');
      await window.api.rebuildIndexes();
      await loadNotes({ refreshOpenNote: true });
      await refreshDiagnostics();
      log('Indexes rebuilt from diagnostics');
      setDiagnosticsBusy(false, 'Rebuild complete');
    } catch (error) {
      log('diagnostics rebuild error: ' + error.message);
      setDiagnosticsBusy(false, 'Rebuild failed: ' + error.message);
    }
  }

  function handleDiagnosticsKeyDown(event) {
    if (event.key === 'Escape' && !diagnosticsBusy) {
      closeDiagnosticsModal();
    }
  }

  window.__openDiagnosticsModalForTest = openDiagnosticsModal;
  window.__openMarkdownReferenceModalForTest = openMarkdownReferenceModal;
  window.__openNoteHistoryModalForTest = openNoteHistoryModal;
  window.__setPaneModeForTest = (mode) => setPaneMode(mode);
  window.__loadNotesForTest = async () => loadNotes({ revision: beginStateRevision() });
  window.__openNoteByPathForTest = async (relPath) => {
    if (!relPath) return { error: 'Path is required' };
    await openNote(relPath, {
      focusEditor: true
    });
    return { success: true, path: relPath };
  };

  if (diagnosticsRefreshBtn) {
    diagnosticsRefreshBtn.onclick = async () => {
      if (diagnosticsBusy) return;
      try {
        setDiagnosticsBusy(true, 'Refreshing diagnostics...');
        await refreshDiagnostics();
        setDiagnosticsBusy(false, diagnosticsFeedback.textContent);
      } catch (error) {
        setDiagnosticsBusy(false, 'Refresh failed: ' + error.message);
      }
    };
  }

  if (diagnosticsRebuildBtn) {
    diagnosticsRebuildBtn.onclick = async () => {
      if (diagnosticsBusy) return;
      await rebuildIndexesFromDiagnostics();
    };
  }

  if (diagnosticsCloseBtn) {
    diagnosticsCloseBtn.onclick = () => {
      if (diagnosticsBusy) return;
      closeDiagnosticsModal();
    };
  }

  if (mcpConfigCopyBtn) {
    mcpConfigCopyBtn.onclick = async () => {
      try {
        await window.api.copyText(mcpConfigCode ? mcpConfigCode.dataset.copyText || mcpConfigCode.textContent || '' : '');
        mcpConfigCopyBtn.textContent = 'Copied';
        if (mcpConfigFeedback) {
          mcpConfigFeedback.textContent = 'Copied to clipboard';
        }
        setTimeout(() => {
          mcpConfigCopyBtn.textContent = 'Copy';
          if (mcpConfigFeedback) {
            mcpConfigFeedback.textContent = '';
          }
        }, 1400);
      } catch (error) {
        if (mcpConfigFeedback) {
          mcpConfigFeedback.textContent = `Copy failed: ${error.message}`;
        }
      }
    };
  }

  if (mcpConfigNewTokenBtn) {
    mcpConfigNewTokenBtn.onclick = async () => {
      if (!window.confirm('Replace the MCP token? Clients using the current token stop working until you give them the new configuration.')) return;
      mcpConfigNewTokenBtn.disabled = true;
      try {
        openMcpConfigModal(await window.api.resetMcpToken());
        if (mcpConfigFeedback) mcpConfigFeedback.textContent = 'New token created. Update your MCP clients.';
      } catch (error) {
        log('MCP token error: ' + error.message);
        if (mcpConfigFeedback) mcpConfigFeedback.textContent = 'Could not replace the token';
      } finally {
        mcpConfigNewTokenBtn.disabled = false;
      }
    };
  }

  if (mcpConfigCloseBtn) {
    mcpConfigCloseBtn.onclick = () => closeMcpConfigModal();
  }

  if (mcpConfigModal) {
    mcpConfigModal.addEventListener('click', (event) => {
      if (event.target === mcpConfigModal) {
        closeMcpConfigModal();
      }
    });
  }

  if (markdownReferenceBtn) {
    markdownReferenceBtn.onclick = () => openMarkdownReferenceModal();
  }

  if (markdownReferenceCloseBtn) {
    markdownReferenceCloseBtn.onclick = () => closeMarkdownReferenceModal();
  }

  if (markdownReferenceModal) {
    markdownReferenceModal.addEventListener('click', (event) => {
      if (event.target === markdownReferenceModal) {
        closeMarkdownReferenceModal();
      }
    });
  }

  async function handleManualSave() {
    if(!dirty || !currentPath || (currentVirtualNote && currentVirtualNote.editable === false)) return;
    try {
      await performSave({ statusText: 'Saved' });
    } catch(e){ log('save error: ' + e.message); }
  }

  saveBtn.onclick = handleManualSave;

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
  
  let pendingRename = null;

  async function performRename(currentTitle, newTitle) {
    if (pendingRename) return;
    let finishRename;
    pendingRename = new Promise(resolve => { finishRename = resolve; });
    try {
      log(`Renaming note from "${currentTitle}" to "${newTitle}"`);
      
      // Save current editor content first if dirty
      if (dirty) {
        const saveOutcome = await performSave({ statusText: 'Saved' });
        if (!saveOutcome.ok) {
          return;
        }
      }
      const revision = beginStateRevision();
      const result = await window.api.renameNote(currentPath, newTitle);
      if (!isActiveStateRevision(revision)) return;
      
      if (result.error) {
        log('Rename error: ' + result.error);
        alert('Failed to rename note: ' + result.error);
        return;
      }
      
      log(`Note renamed successfully: ${result.oldSlug} → ${result.newSlug}`);
      const renamedPath = result.currentPath || result.newPath;
      applyAuthoritativeLinkState(result.linkStats, { currentPath: renamedPath });
      updateGlobalCurrentPath(renamedPath);
      await loadNotes({ revision, preferredPath: renamedPath });
      
      log('Rename completed and UI updated');
    } catch (e) {
      log('Rename error: ' + e.message);
      alert('Failed to rename note: ' + e.message);
    } finally {
      pendingRename = null;
      finishRename();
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
  async function handleDeleteSuccess(linkStats, revision, deletedPath) {
    log('handleDeleteSuccess: updating UI after successful deletion');
    clearOpenNoteState();
    applyAuthoritativeLinkState(linkStats, { currentPath: null, clearBacklinks: true });
    await loadNotes({ revision: beginStateRevision() });
    window.setTimeout(() => {
      ensureHomeNoteOnStartup({ focusEditor: true })
        .catch((error) => log('post-delete home load error: ' + error.message));
    }, 0);
    log('handleDeleteSuccess: UI update complete');
  }
  
  // Perform the actual deletion
  async function performDelete(notePath) {
    try {
      log(`performDelete: deleting ${notePath}`);
      
      // Call the delete API
      const revision = beginStateRevision();
      const result = await window.api.deleteNote(notePath);
      if (!isActiveStateRevision(revision) && currentPath && currentPath !== notePath) return;
      
      // Handle error response
      if (!result.ok || result.error) {
        const errorMsg = result.error || 'Unknown error occurred during deletion';
        log('Delete error: ' + errorMsg);
        alert('Failed to delete note: ' + errorMsg);
        return;
      }
      
      log(`Note deleted successfully: ${notePath}`);
      
      // Handle success - delegate to handleDeleteSuccess
      await handleDeleteSuccess(result.linkStats, revision, notePath);
      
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

  async function moveCurrentNote(destinationCollection) {
    if (movingNote) return;
    if (!currentPath || (currentVirtualNote && currentVirtualNote.editable === false)) {
      setAutosaveStatus('Select a regular note to move');
      return;
    }
    const notePath = currentPath;
    let moved = false;
    movingNote = true;
    editorEl.disabled = true;
    clearPendingAutosaveTimer();
    try {
      const collection = await window.api.getCurrentCollection();
      // A rejected move should not rewrite a clean note or its metadata.
      if (dirty || inFlightSaveRequest || saveConflictState || pendingExternalChange) {
        const saved = await performSave({ statusText: 'Saved', saveReason: 'navigation' });
        if (!saved.ok) return;
      }
      if (currentPath !== notePath) return;
      editorEl.disabled = true;
      setAutosaveStatus('Moving note...');
      const result = await window.api.moveNoteToCollection(notePath, destinationCollection, collection.path, currentNoteFreshness);
      if (!result || !result.ok) throw new Error(result && result.error || 'Unable to move note');
      moved = true;
      clearOpenNoteState();
      applyAuthoritativeLinkState(result.linkStats, { currentPath: null, clearBacklinks: true });
      await loadNotes({ revision: beginStateRevision() });
      movingNote = false;
      const nextNote = notesCache.find(note => note && note.path);
      if (nextNote) await openNote(nextNote.path);
      const destinationName = destinationCollection.replace(/\\/g, '/').split('/').filter(Boolean).pop();
      setAutosaveStatus(`Note moved to ${destinationName}`);
      if (result.warnings && result.warnings.length) setAutosaveStatus(result.warnings.join(' '));
    } catch (error) {
      log('Move note failed: ' + error.message);
      setAutosaveStatus((moved ? 'Note moved, but the view could not refresh: ' : 'Could not move note: ') + error.message);
    } finally {
      movingNote = false;
      if (currentPath && !(currentVirtualNote && currentVirtualNote.editable === false)) editorEl.disabled = false;
    }
  }

  async function saveCurrentEditorState(reason) {
    if (!currentPath) return null;
    const outcome = await performSave({
      statusText: 'Saved',
      traceMessage: reason,
      saveReason: 'navigation'
    });
    return outcome.ok ? outcome.result : null;
  }

  window.__flushDirtyEditorBeforeClose = async () => {
    rememberEditorPosition();
    if (!(await secondaryWorkspace.flush()).ok) return { ok: false };
    if (!dirty || !currentPath || (currentVirtualNote && currentVirtualNote.editable === false)) {
      clearPendingAutosaveTimer();
      return { ok: true, skipped: true };
    }

    try {
      const outcome = await performSave({
        statusText: 'Saved',
        traceMessage: 'Saved before window close',
        saveReason: 'shutdown'
      });
      return outcome && outcome.ok ? { ok: true } : { ok: false, outcome };
    } catch (error) {
      log('Close save failed: ' + error.message);
      return { ok: false, error: error.message };
    }
  };

  async function persistDirtyEditorStateBeforeNavigation(targetPath) {
    if (!dirty || !currentPath || targetPath === currentPath) return true;
    if (currentVirtualNote && currentVirtualNote.editable === false) return true;
    try {
      const saved = await saveCurrentEditorState('Saved before navigating to another note');
      return Boolean(saved);
    } catch (error) {
      setAutosaveStatus('Save failed', { allowConflictOverride: true });
      log('Navigation save failed: ' + error.message);
      return false;
    }
  }

  async function persistDirtyEditorStateBeforeSearchNavigation() {
    if (!dirty || !currentPath) return true;
    if (currentVirtualNote && currentVirtualNote.editable === false) return true;
    try {
      const saved = await saveCurrentEditorState('Saved before opening search result');
      return Boolean(saved);
    } catch (error) {
      setAutosaveStatus('Save failed', { allowConflictOverride: true });
      log('Search navigation save failed: ' + error.message);
      return false;
    }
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
  const isImage = /\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(file.name);
  const snippet = isImage ? `![${file.name}](${encodeImagePath(relPath)})` : `[${file.name}](${relPath})`;
  // Append markdown reference at end
  editorEl.value = (editorEl.value.trimEnd() + `\n\n${snippet}\n`).trimStart();
        await renderPreview();
        updateGlobalDirty(true);
        await saveCurrentEditorState('Attachment inserted');
  log('Attachment inserted: ' + relPath);
  await refreshAttachments();
      } catch (e) {
        log('Attachment failed: ' + e.message);
      } finally {
        filePicker.value = '';
      }
    });
  }

  function dataTransferHasFiles(dataTransfer) {
    return Boolean(dataTransfer && Array.from(dataTransfer.types || []).includes('Files'));
  }

  function isMarkdownFile(file) {
    return Boolean(file && /\.md$/i.test(file.name || ''));
  }

  function getDropOffset(event) {
    if (!editorEl || typeof editorEl.posAtCoords !== 'function') return editorEl.selectionStart || 0;
    const pos = editorEl.posAtCoords({ x: event.clientX, y: event.clientY });
    if (typeof pos === 'number') return pos;
    return editorEl.selectionStart || 0;
  }

  function getLineColumnForOffset(content, offset) {
    const safeOffset = Math.max(0, Math.min(offset, content.length));
    const before = content.slice(0, safeOffset);
    const lines = before.split('\n');
    return {
      line: lines.length,
      column: lines[lines.length - 1].length + 1
    };
  }

  function parseDroppedMarkdown(file, rawContent) {
    const fallbackTitle = String(file.name || 'Imported note').replace(/\.md$/i, '').trim() || 'Imported note';
    const normalizedContent = String(rawContent || '').replace(/^\uFEFF/, '');
    const frontMatterMatch = normalizedContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (!frontMatterMatch) {
      return { title: fallbackTitle, noteContent: normalizedContent };
    }

    const frontMatter = frontMatterMatch[1] || '';
    const titleMatch = frontMatter.match(/^title:\s*(.+?)\s*$/m);
    const title = titleMatch
      ? titleMatch[1].replace(/^['"]|['"]$/g, '').trim()
      : fallbackTitle;
    return {
      title: title || fallbackTitle,
      noteContent: normalizedContent.slice(frontMatterMatch[0].length)
    };
  }

  function showMarkdownDropDecision(file, dropInfo) {
    if (!markdownDropModal || !markdownDropCreateBtn || !markdownDropCreateOpenBtn || !markdownDropInsertBtn || !markdownDropCancelBtn) {
      return Promise.resolve('create');
    }

    if (markdownDropDecisionCleanup) {
      markdownDropDecisionCleanup();
      markdownDropDecisionCleanup = null;
    }

    return new Promise((resolve) => {
      const fileName = file && file.name ? file.name : 'Markdown file';
      const targetTitle = noteTitleEl.textContent || currentPath || 'current note';
      if (markdownDropSubtitle) {
        markdownDropSubtitle.textContent = fileName;
      }
      if (markdownDropSummary) {
        markdownDropSummary.innerHTML = currentPath
          ? `Create <strong>${escapeHtml(fileName)}</strong> as a new note, open the new note after creating it, or insert its text into <strong>${escapeHtml(targetTitle)}</strong> at line ${dropInfo.line}, column ${dropInfo.column}.`
          : `Create <strong>${escapeHtml(fileName)}</strong> as a new note, or open the new note after creating it.`;
      }
      markdownDropInsertBtn.style.display = currentPath ? '' : 'none';
      markdownDropModal.style.display = 'block';

      const finish = (decision) => {
        markdownDropModal.style.display = 'none';
        cleanup();
        resolve(decision);
      };
      const onCreate = () => finish('create');
      const onCreateOpen = () => finish('create-open');
      const onInsert = () => finish('insert');
      const onCancel = () => finish('cancel');
      const onModalClick = (event) => {
        if (event.target === markdownDropModal) finish('cancel');
      };
      const onKeyDown = (event) => {
        if (event.key === 'Escape') finish('cancel');
      };
      const cleanup = () => {
        markdownDropCreateBtn.removeEventListener('click', onCreate);
        markdownDropCreateOpenBtn.removeEventListener('click', onCreateOpen);
        markdownDropInsertBtn.removeEventListener('click', onInsert);
        markdownDropCancelBtn.removeEventListener('click', onCancel);
        markdownDropModal.removeEventListener('click', onModalClick);
        document.removeEventListener('keydown', onKeyDown, true);
        markdownDropDecisionCleanup = null;
      };

      markdownDropCreateBtn.addEventListener('click', onCreate);
      markdownDropCreateOpenBtn.addEventListener('click', onCreateOpen);
      markdownDropInsertBtn.addEventListener('click', onInsert);
      markdownDropCancelBtn.addEventListener('click', onCancel);
      markdownDropModal.addEventListener('click', onModalClick);
      document.addEventListener('keydown', onKeyDown, true);
      markdownDropDecisionCleanup = cleanup;
      markdownDropCreateOpenBtn.focus({ preventScroll: true });
    });
  }

  async function createNoteFromDroppedMarkdown(file, rawContent, options = {}) {
    const parsed = parseDroppedMarkdown(file, rawContent);
    const shouldOpen = options.open === true;
    if (shouldOpen && dirty && currentPath) {
      const saved = await persistDirtyEditorStateBeforeNavigation(null);
      if (!saved) return false;
    }
    const created = await window.api.createNote(parsed.title, parsed.noteContent);
    const createdPath = created.currentPath || created.path;
    const revision = beginStateRevision();
    if (shouldOpen) {
      markNoteViewed(createdPath);
    }
    applyAuthoritativeLinkState(created.linkStats, { clearBacklinks: !currentPath });
    if (shouldOpen) {
      await loadNotes({
        revision,
        preferredPath: createdPath,
        focusEditor: true
      });
    } else {
      await loadNotes({
        revision,
        resetSidebarScroll: false
      });
    }
    log('Created note from dropped markdown: ' + (file.name || parsed.title));
    return true;
  }

  async function insertDroppedMarkdown(file, rawContent, dropOffset) {
    const content = String(rawContent || '').replace(/^\uFEFF/, '');
    const before = editorEl.value.slice(0, dropOffset);
    const after = editorEl.value.slice(dropOffset);
    editorEl.value = `${before}${content}${after}`;
    editorEl.setSelectionRange(dropOffset, dropOffset + content.length);
    await renderPreview();
    updateGlobalDirty(true);
    saveBtn.disabled = false;
    setAutosaveStatus('Markdown inserted');
    scheduleAutosave();
    log('Inserted dropped markdown at editor position: ' + (file.name || 'markdown file'));
  }

  async function attachDroppedFile(file) {
    if (file.size > 5 * 1024 * 1024) {
      log('Attachment too large (>5MB): ' + file.name);
      return false;
    }
    const base64 = await fileToBase64(file);
    log('Dropping attachment ' + file.name + ' (' + file.size + ' bytes)');
    const res = await window.api.attachFile(currentPath, file.name, base64);
    if (res && res.error) {
      log('Attachment error: ' + res.error);
      return false;
    }
    const relPath = res.path;
    const isImage = /\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(file.name);
    const snippet = isImage ? `![${file.name}](${encodeImagePath(relPath)})` : `[${file.name}](${relPath})`;
    editorEl.value = (editorEl.value.trimEnd() + `\n\n${snippet}\n`).trimStart();
    await renderPreview();
    updateGlobalDirty(true);
    return true;
  }

  // Drag & Drop support for markdown imports and attachments
  window.addEventListener('dragover', (e) => {
    if (!dataTransferHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    document.body.classList.add('drag-over');
  }, true);
  window.addEventListener('dragleave', (e) => {
    if (e.target === document.body) document.body.classList.remove('drag-over');
  }, true);
  window.addEventListener('drop', async (e) => {
    if (!dataTransferHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    document.body.classList.remove('drag-over');
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    const files = Array.from(e.dataTransfer.files);
    const dropOffset = currentPath ? getDropOffset(e) : 0;
    const dropInfo = getLineColumnForOffset(editorEl.value || '', dropOffset);
    if (currentPath) {
      editorEl.focus({ preventScroll: true });
      editorEl.setSelectionRange(dropOffset, dropOffset);
    }

    let attachmentChanged = false;
    for (const file of files) {
      try {
        if (isMarkdownFile(file)) {
          const rawContent = await file.text();
          const decision = await showMarkdownDropDecision(file, dropInfo);
          if (decision === 'create') {
            await createNoteFromDroppedMarkdown(file, rawContent, { open: false });
          } else if (decision === 'create-open') {
            await createNoteFromDroppedMarkdown(file, rawContent, { open: true });
          } else if (decision === 'insert' && currentPath) {
            await insertDroppedMarkdown(file, rawContent, dropOffset);
          } else {
            log('Markdown drop cancelled: ' + (file.name || 'markdown file'));
          }
          continue;
        }

        if (!currentPath) continue;
        const changed = await attachDroppedFile(file);
        attachmentChanged = attachmentChanged || changed;
      } catch (err) {
        log('Drop failed: ' + err.message);
      }
    }
    if (attachmentChanged && dirty) {
      try { await saveCurrentEditorState('Dropped files saved'); } catch(e){ log('Save after drop failed: ' + e.message); }
    }
    if (attachmentChanged) {
      await refreshAttachments();
    }
  }, true);

  // Initialize
  createEditorBridge(editorEl);
  setPaneMode('dual', { notifyMain: false });
  applyEditorWrapPreference(isEditorWrapEnabled(), { syncPreview: false });
  applyEditorLineNumbersPreference(isEditorLineNumbersEnabled());
  window.addEventListener('resize', () => {
    scheduleEditorAlignmentLog('window-resize');
  });
  applySidebarCollapsedPreference(isSidebarCollapsed());
  editorEl.disabled = true;
  if (attachBtn) attachBtn.disabled = true;
  if (historyBtn) historyBtn.disabled = true;
  renameBtn.disabled = true;
  deleteBtn.disabled = true;
  if (window.api) { 
    void (async () => {
      await updateCollectionDisplay();
      await restoreWorkspaceSession();
    })();
    log('Ready'); 
  } else { 
    log('window.api missing'); 
  }
  window.addEventListener('beforeunload', rememberEditorPosition);

  // Listen for menu commands from main process
  if (window.api && window.api.onMenuCommand) {
    window.api.onMenuCommand((command, payload) => {
      if (movingNote) return;
      if (command === 'open-global-search') {
        openGlobalSearchModal();
        return;
      }
      if (command === 'open-command-palette') {
        openCommandPaletteModal();
        return;
      }
      // Reuse palette actions and their availability checks for menu additions.
      if (['open-home-note', 'open-incomplete-tasks', 'toggle-mcp-server', 'toggle-wrap', 'toggle-line-numbers', 'toggle-sidebar'].includes(command)) {
        const action = getCommandPaletteDefinitions().find(item => item.id === command);
        if (action) Promise.resolve(action.run()).catch(error => log('Menu command failed: ' + error.message));
        return;
      }
      if (command === 'move-note') {
        moveCurrentNote(payload);
        return;
      }
      if (command === 'toggle-debug') {
        toggleDebugWindow();
        return;
      }
      if (command === 'open-diagnostics') {
        openDiagnosticsModal();
        return;
      }
      if (command === 'save-note') {
        if (secondaryWorkspace.isFocused()) void secondaryWorkspace.flush();
        else saveBtn.click();
        return;
      }
      if (command === 'new-note') {
        showNewNoteModal();
        return;
      }
      if (command === 'rename-note') {
        renameBtn.click();
        return;
      }
      if (command === 'delete-note') {
        deleteBtn.click();
        return;
      }
      if (command === 'attach-file') {
        attachBtn.click();
        return;
      }
      if (command === 'set-pane-mode') {
        setPaneMode(payload);
        return;
      }
      if (command === 'open-markdown-reference') {
        openMarkdownReferenceModal();
        return;
      }
      if (command === 'find-in-note') {
        if (isCommandSurfaceOpen()) return;
        openFindBar('find');
        return;
      }
      if (command === 'replace-in-note') {
        if (isCommandSurfaceOpen()) return;
        openFindBar('replace');
        return;
      }
      if (command === 'format-bold') {
        if (!isCommandSurfaceOpen() && isEditorFocused()) doBold();
        return;
      }
      if (command === 'format-italic') {
        if (!isCommandSurfaceOpen() && isEditorFocused()) doItalic();
        return;
      }
      if (command === 'format-checkbox') {
        if (!isCommandSurfaceOpen() && isEditorFocused()) doCheckbox();
        return;
      }
      if (command === 'open-note-history') {
        if (isCommandSurfaceOpen()) return;
        openNoteHistoryModal();
        return;
      }
      if (command === 'open-deleted-notes') {
        if (isCommandSurfaceOpen()) return;
        openDeletedNotesModal();
      }
    });
  }

  // Listen for index rebuilds triggered from menu
  if (window.api && window.api.onIndexesRebuilt) {
    window.api.onIndexesRebuilt(() => {
      loadNotes({ refreshOpenNote: true });
      updateCollectionDisplay();
      log('Indexes rebuilt from menu');
      if (isGlobalSearchModalOpen()) void runGlobalSearch({ background: true });
    });
  }

  if (window.api && window.api.onIndexHealthChanged) {
    window.api.onIndexHealthChanged(async (data) => {
      currentIndexHealth = data || currentIndexHealth;
      await updateCollectionDisplay();
      if (diagnosticsModal && diagnosticsModal.style.display === 'block' && latestDiagnosticsData) {
        renderDiagnostics(latestDiagnosticsData);
        if (!diagnosticsBusy && diagnosticsFeedback) {
          diagnosticsFeedback.textContent = currentIndexHealth.message || 'Diagnostics loaded';
        }
      }
      if (currentIndexHealth.phase === 'ready') {
        log(currentIndexHealth.message || 'Index ready');
      } else if (currentIndexHealth.phase === 'error') {
        log(currentIndexHealth.message || 'Index validation issue');
      }
    });
  }

  // Listen for collection changes
  if (window.api && window.api.onCollectionChanged) {
    window.api.onCollectionChanged(async (data) => {
      rememberEditorPosition();
      await secondaryWorkspace.close({ switching: true });
      closeGlobalSearchModal();
      log(`Collection changed to: ${data.collection}`);
      if (data.validation && data.validation.message) {
        log(`Collection info: ${data.validation.message}`);
      }
      
      // Reset current state
      clearOpenNoteState();
      applyAuthoritativeLinkState({}, { currentPath: null, clearBacklinks: true });
      
      // Update collection display
      await updateCollectionDisplay();
      
      // Show collection information after loading, so opening Home does not clear it.
      const loadedPath = await restoreWorkspaceSession();
      if (loadedPath && !dirty && !saveConflictState) {
        setAutosaveStatus(data.validation && !data.validation.isEmpty && data.validation.message
          ? data.validation.message
          : 'Collection loaded');
      }
      log('Collection switched successfully');
    });
  }

  if (window.api && window.api.onNotesStateChanged) {
    window.api.onNotesStateChanged(async (data) => {
      // A rename removes the old path before its reply can select the new one.
      // Refresh only after that transition, so watcher events cannot cancel it.
      if (pendingRename) {
        const collection = currentCollectionKey;
        await pendingRename;
        if (collection !== currentCollectionKey) return;
      }
      const reason = data && data.reason ? data.reason : 'unknown';
      if (reason === 'search-index-updated') {
        if (isGlobalSearchModalOpen()) void runGlobalSearch({ background: true });
        return;
      }
      const relPath = data && data.relPath ? data.relPath : null;
      void secondaryWorkspace.refresh(relPath);
      const isCurrentNoteExternalUpdate =
        reason === 'note-updated' &&
        relPath &&
        currentPath &&
        relPath === currentPath;

      if (isCurrentNoteExternalUpdate && dirty) {
        setPendingExternalChange({
          relPath,
          reason,
          detectedAt: new Date().toISOString()
        });
        void openConflictRecoveryModal({
          source: 'external-change'
        });
      }

      const canRefreshOpenNote = !movingNote && !dirty && !saveConflictState;
      const shouldRefreshOpenNote =
        canRefreshOpenNote &&
        (
          !relPath ||
          relPath === currentPath ||
          reason === 'index-rebuilt' ||
          reason === 'index-repaired' ||
          reason === 'logseq-import'
        );
      const refreshRevision = shouldRefreshOpenNote
        ? undefined
        : stateRevisionController.current;

      logNavigationState('notes-state-changed:event', {
        reason,
        relPath,
        shouldRefreshOpenNote,
        refreshRevision: refreshRevision ?? null
      });

      await loadNotes({
        revision: refreshRevision,
        refreshOpenNote: shouldRefreshOpenNote
      });

      logNavigationState('notes-state-changed:after-refresh', {
        reason,
        relPath,
        shouldRefreshOpenNote,
        refreshRevision: refreshRevision ?? null
      });
      if (isGlobalSearchModalOpen()) void runGlobalSearch({ background: true });
    });
  }

  function toggleDebugWindow() {
    if(debugArea.style.display==='none'){
      debugArea.style.display='block';
      if (scrollMetricsEl) scrollMetricsEl.style.display = 'block';
      document.body.style.paddingBottom='170px';
      log('Debug window shown');
      updateScrollDiagnostics('debug-on');
    } else {
      debugArea.style.display='none';
      if (scrollMetricsEl) scrollMetricsEl.style.display = 'none';
      document.body.style.paddingBottom='0';
      log('Debug window hidden');
    }
  }

  // ---- Formatting helpers ----
  const MARKDOWN_INDENT = '    ';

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
    beginStateRevision();
    updateGlobalDirty(true); saveBtn.disabled=false; setAutosaveStatus('Editing...', { allowConflictOverride: true }); renderPreview(); scheduleAutosave(); // async but no await needed for immediate UI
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
    beginStateRevision();
    updateGlobalDirty(true); saveBtn.disabled=false; setAutosaveStatus('Editing...', { allowConflictOverride: true }); renderPreview(); scheduleAutosave(); // async but no await needed for immediate UI
  }

  function adjustSelectedLineIndent(outdent = false){
    if(editorEl.disabled) return false;

    const value = editorEl.value;
    const selectionStart = editorEl.selectionStart;
    const selectionEnd = editorEl.selectionEnd;
    const lineStart = value.lastIndexOf('\n', Math.max(0, selectionStart - 1)) + 1;
    const blockSelectionEnd = (
      selectionEnd > selectionStart &&
      value.charAt(selectionEnd - 1) === '\n'
    )
      ? selectionEnd - 1
      : selectionEnd;
    let lineEnd = value.indexOf('\n', blockSelectionEnd);
    if (lineEnd === -1) lineEnd = value.length;

    const selectedBlock = value.slice(lineStart, lineEnd);
    const lines = selectedBlock.split('\n');
    let removedBeforeSelection = 0;
    let changed = false;

    const updatedLines = lines.map((line, index) => {
      if (!outdent) {
        changed = true;
        return MARKDOWN_INDENT + line;
      }

      let removeCount = 0;
      if (line.startsWith(MARKDOWN_INDENT)) {
        removeCount = MARKDOWN_INDENT.length;
      } else {
        const leadingSpaces = line.match(/^ +/);
        if (leadingSpaces) {
          removeCount = Math.min(leadingSpaces[0].length, MARKDOWN_INDENT.length);
        } else if (line.startsWith('\t')) {
          removeCount = 1;
        }
      }

      if (removeCount > 0) {
        changed = true;
        if (index === 0) {
          removedBeforeSelection = Math.min(removeCount, selectionStart - lineStart);
        }
        return line.slice(removeCount);
      }

      return line;
    });

    if (!changed) return false;

    const updatedBlock = updatedLines.join('\n');
    editorEl.value = value.slice(0, lineStart) + updatedBlock + value.slice(lineEnd);

    if (!outdent) {
      const indentDelta = MARKDOWN_INDENT.length;
      const selectionLineCount = updatedLines.length;
      editorEl.selectionStart = selectionStart + indentDelta;
      editorEl.selectionEnd = selectionEnd + (indentDelta * selectionLineCount);
    } else {
      const removedTotal = selectedBlock.length - updatedBlock.length;
      editorEl.selectionStart = Math.max(lineStart, selectionStart - removedBeforeSelection);
      editorEl.selectionEnd = Math.max(editorEl.selectionStart, selectionEnd - removedTotal);
    }

    beginStateRevision();
    updateGlobalDirty(true); saveBtn.disabled=false; setAutosaveStatus('Editing...', { allowConflictOverride: true }); renderPreview(); scheduleAutosave(); // async but no await needed for immediate UI
    return true;
  }

  // Inline functions for context menu actions (no toolbar buttons now)
  function doBold(){ applyWrap('**','**','bold'); }
  function doItalic(){ applyWrap('*','*','italic'); }
  function doCheckbox(){ applyLinePrefix('- [ ] '); }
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
    beginStateRevision();
    updateGlobalDirty(true); saveBtn.disabled=false; setAutosaveStatus('Editing...', { allowConflictOverride: true }); renderPreview(); scheduleAutosave(); // async but no await needed for immediate UI
  }
  function doImage(){
    if(editorEl.disabled) return;
    const url = prompt('Image path or URL:','');
    if(!url) return;
    applyWrap('![',' ](' + url + ')','alt');
  }

  async function runClipboardAction(action){
    if (!window.api || !window.api.clipboardAction) return false;
    editorEl.focus({ preventScroll: true });
    try {
      return await window.api.clipboardAction(action);
    } catch (error) {
      log(`clipboard action failed (${action}): ${error.message}`);
      return false;
    }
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
    if (attachmentsOpen && attachmentsEl && !attachmentsEl.contains(e.target)) {
      setAttachmentsOpen(false);
    }
  });
  if(editorCtxMenu){
    editorCtxMenu.addEventListener('click', async (e)=>{
      const menuItem = e.target && e.target.closest && e.target.closest('[data-action]');
      const act = menuItem && menuItem.dataset.action;
      if(!act) return;
      editorCtxMenu.style.display='none';
      if(act==='cut' || act==='copy' || act==='paste') await runClipboardAction(act);
      else if(act==='bold') doBold();
      else if(act==='italic') doItalic();
      else if(act==='checkbox') doCheckbox();
      else if(act==='heading') doHeading();
      else if(act==='link') doLink();
      else if(act==='image') doImage();
    });
  }

  async function refreshAttachments(){
    if (!attachmentsEl || !currentPath || !window.api.listAttachments) return;
    if (currentVirtualNote && currentVirtualNote.editable === false) {
      renderAttachmentsPanel([]);
      return;
    }
    try {
      const list = await window.api.listAttachments(currentPath);
      renderAttachmentsPanel(list);
    } catch (e) {
      renderAttachmentsPanel([], { message: 'Error loading attachments' });
    }
  }

  function refreshBacklinksPanel(){
    if(!backlinksBody || !currentPath) {
      backlinksBody.textContent = 'None';
      return;
    }
    const currentSlug = getCurrentSlug();
    const preferredSourceSlug = getPreferredBacklinkSourceSlug();
    const inbound = [...getLinkStatsForSlug(currentSlug).inboundFrom].sort((a, b) => {
      if (a === preferredSourceSlug) return -1;
      if (b === preferredSourceSlug) return 1;
      return 0;
    });
    
    backlinksBody.innerHTML='';
    if(!inbound.length){ 
      backlinksBody.textContent='None'; 
      return; 
    }
    
    inbound.forEach(slug => {
      const path = slugToPath[slug];
      if(!path) return;
      const a = document.createElement('a');
      a.href='#'+slug;
      a.textContent=slug;
      a.className = slug === preferredSourceSlug ? 'preferred-backlink' : '';
      a.title = slug === preferredSourceSlug ? 'Backlink used to reach this note' : '';
      a.style.display='inline-block';
      a.style.marginRight='8px';
      a.onclick=(e)=>{ e.preventDefault(); openNote(path, { navigationMode: 'backlink' }); };
      backlinksBody.appendChild(a);
    });
  }


  function getPinToggleIconMarkup(isPinned) {
    if (isPinned) {
      return '<span class="pin-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M15 3a1 1 0 0 1 1 1v2.59l2.7 2.7a1 1 0 0 1-.7 1.71H13v5.59l1.7 1.7a1 1 0 0 1-1.41 1.41L12 18.41l-1.29 1.29a1 1 0 0 1-1.41-1.41L11 16.59V11H6a1 1 0 0 1-.7-1.71L8 6.59V4a1 1 0 0 1 1-1z"></path></svg></span>';
    }

    return '<span class="pin-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M15 3a1 1 0 0 1 1 1v2.59l2.7 2.7a1 1 0 0 1-.7 1.71H13v5.59l1.7 1.7a1 1 0 0 1-1.41 1.41L12 18.41l-1.29 1.29a1 1 0 0 1-1.41-1.41L11 16.59V11H6a1 1 0 0 1-.7-1.71L8 6.59V4a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path></svg></span>';
  }

  function renderNoteListWithBadges(notes){
    noteListEl.innerHTML='';
    notes.forEach(n => {
      const row = document.createElement('div');
      const btn = document.createElement('button');
      const pinBtn = document.createElement('button');
      const slug = n.slug;
      const count = getLinkStatsForSlug(slug).inbound;
      const label = n.title || slug;
      const pinned = isPinnedNote(n);
      const fixedPinned = isFixedPinnedNote(n);
      const userPinned = isUserPinnedNote(n);
      row.className = 'note-list-row';
      btn.type = 'button';
      btn.className = 'note-open-btn';
      btn.dataset.slug = slug;
      btn.dataset.path = n.path;
      btn.classList.toggle('pinned', pinned);
      btn.title = pinned ? 'Pinned note' : '';
      btn.innerHTML = `${label}${pinned ? ' <span class="pin-badge">Pinned</span>' : ''}${count > 0 ? ` <span class="inbound-badge">${count}</span>` : ''}`;
      btn.onclick = () => openNote(n.path, { focusEditor: true });
      pinBtn.type = 'button';
      pinBtn.className = 'note-pin-toggle';
      pinBtn.classList.toggle('active', userPinned);
      pinBtn.classList.toggle('fixed', fixedPinned);
      pinBtn.innerHTML = getPinToggleIconMarkup(userPinned || fixedPinned);
      pinBtn.title = fixedPinned ? 'This note is always pinned' : (userPinned ? 'Unpin note' : 'Pin note');
      pinBtn.disabled = fixedPinned;
      pinBtn.setAttribute('aria-label', pinBtn.title);
      pinBtn.setAttribute('aria-pressed', (userPinned || fixedPinned) ? 'true' : 'false');
      pinBtn.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        togglePinnedNote(n);
      };
      row.appendChild(btn);
      row.appendChild(pinBtn);
      noteListEl.appendChild(row);
    });
    updateNoteListSelection();
  }

  function updateNoteListBadges(){
    [...noteListEl.querySelectorAll('.note-open-btn')].forEach(btn => {
      const slug = btn.dataset.slug;
      if(!slug) return;
      const count = getLinkStatsForSlug(slug).inbound;
      const note = notesCache.find(entry => entry.slug === slug);
      const label = (note && note.title) || slug;
      const pinned = isPinnedNote(note);
      const fixedPinned = isFixedPinnedNote(note);
      const userPinned = isUserPinnedNote(note);
      const row = btn.closest('.note-list-row');
      const pinBtn = row && row.querySelector('.note-pin-toggle');
      btn.classList.toggle('pinned', pinned);
      btn.title = pinned ? 'Pinned note' : '';
      btn.innerHTML = `${label}${pinned ? ' <span class="pin-badge">Pinned</span>' : ''}${count > 0 ? ` <span class="inbound-badge">${count}</span>` : ''}`;
      if (pinBtn) {
        pinBtn.classList.toggle('active', userPinned);
        pinBtn.classList.toggle('fixed', fixedPinned);
        pinBtn.innerHTML = getPinToggleIconMarkup(userPinned || fixedPinned);
        pinBtn.title = fixedPinned ? 'This note is always pinned' : (userPinned ? 'Unpin note' : 'Pin note');
        pinBtn.disabled = fixedPinned;
        pinBtn.setAttribute('aria-label', pinBtn.title);
        pinBtn.setAttribute('aria-pressed', (userPinned || fixedPinned) ? 'true' : 'false');
      }
    });
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function setReplaceMode(enabled) {
    replaceMode = !!enabled;
    if (replaceInput) replaceInput.style.display = replaceMode ? '' : 'none';
    if (replaceBtn) replaceBtn.style.display = replaceMode ? '' : 'none';
    if (replaceAllBtn) replaceAllBtn.style.display = replaceMode ? '' : 'none';
  }

  function openFindBar(mode = 'find') {
    if (!findBar) return;
    setReplaceMode(mode === 'replace');
    findBar.style.display = 'flex';
    findInput.value = editorEl.value && editorEl.selectionStart !== editorEl.selectionEnd
      ? editorEl.value.slice(editorEl.selectionStart, editorEl.selectionEnd)
      : findInput.value;
    refreshFindMatches();
    requestAnimationFrame(() => {
      const targetInput = replaceMode && replaceInput && findInput.value.trim()
        ? replaceInput
        : findInput;
      targetInput.focus();
      targetInput.select();
    });
  }

  function closeFindBar() {
    if (!findBar) return;
    setReplaceMode(false);
    findBar.style.display = 'none';
    findMatches = [];
    activeFindIndex = -1;
    updateFindStatus();
    editorEl.focus();
  }

  function updateFindStatus() {
    if (!findStatus) return;
    if (!findMatches.length || activeFindIndex < 0) {
      findStatus.textContent = '0/0';
      return;
    }
    findStatus.textContent = `${activeFindIndex + 1}/${findMatches.length}`;
  }

  function refreshFindMatches(options = {}) {
    const query = (findInput && findInput.value || '').trim();
    const previousActiveIndex = activeFindIndex;
    findMatches = [];
    activeFindIndex = -1;

    if (!query) {
      if (codeMirrorView) {
        codeMirrorView.dispatch({
          effects: setSearchQuery.of(new SearchQuery({ search: '', caseSensitive: false, literal: true }))
        });
      }
      updateFindStatus();
      return;
    }

    if (codeMirrorView) {
      codeMirrorView.dispatch({
        effects: setSearchQuery.of(new SearchQuery({ search: query, caseSensitive: false, literal: true }))
      });
    }

    findMatches = collectFindMatches(editorEl.value, query, { caseSensitive: false });

    if (!findMatches.length) {
      updateFindStatus();
      return;
    }

    activeFindIndex = resolveActiveFindIndex(findMatches, editorEl.selectionStart, {
      preserveIndex: options.preserveIndex === true,
      previousIndex: previousActiveIndex
    });

    if (options.updateSelection !== false) {
      selectFindMatch(activeFindIndex, { focusEditor: false });
      return;
    }
    updateFindStatus();
  }

  function selectFindMatch(index, options = {}) {
    if (!findMatches.length) {
      activeFindIndex = -1;
      updateFindStatus();
      return;
    }

    const focusEditor = options.focusEditor !== false;
    activeFindIndex = ((index % findMatches.length) + findMatches.length) % findMatches.length;
    const match = findMatches[activeFindIndex];
    if (focusEditor) {
      editorEl.focus();
    }
    editorEl.setSelectionRange(match.start, match.end);
    scrollEditorToOffset(match.start);
    updateFindStatus();
  }

  function stepFindMatch(direction) {
    return stepFindMatchWithOptions(direction);
  }

  function stepFindMatchWithOptions(direction, options = {}) {
    if (!findMatches.length) {
      refreshFindMatches();
      return false;
    }
    selectFindMatch(activeFindIndex + direction, {
      focusEditor: options.focusEditor !== false
    });

    if (options.focusControl === true) {
      const control = resolveFindStepFocusElement(direction, { findPrevBtn, findNextBtn });
      if (control && typeof control.focus === 'function') {
        control.focus({ preventScroll: true });
      }
    }

    return true;
  }

  function updateEditorAfterReplace() {
    beginStateRevision();
    updateGlobalDirty(true);
    saveBtn.disabled = false;
    setAutosaveStatus('Editing...', { allowConflictOverride: true });
    renderPreview();
    scheduleAutosave();
  }

  function replaceCurrentMatch() {
    if (editorEl.disabled || !findMatches.length || activeFindIndex < 0 || !codeMirrorView) return false;
    const replacement = replaceInput ? replaceInput.value : '';
    codeMirrorView.dispatch({
      effects: setSearchQuery.of(new SearchQuery({
        search: (findInput && findInput.value) || '',
        caseSensitive: false,
        literal: true,
        replace: replacement
      }))
    });
    replaceNext(codeMirrorView);
    updateEditorAfterReplace();
    refreshFindMatches();
    if (findMatches.length) {
      const nextIndex = Math.min(activeFindIndex, findMatches.length - 1);
      selectFindMatch(nextIndex);
    }
    return true;
  }

  function replaceAllMatches() {
    const query = (findInput && findInput.value || '').trim();
    if (editorEl.disabled || !query || !codeMirrorView) return 0;

    const replacement = replaceInput ? replaceInput.value : '';
    const matchCount = findMatches.length;
    codeMirrorView.dispatch({
      effects: setSearchQuery.of(new SearchQuery({
        search: query,
        caseSensitive: false,
        literal: true,
        replace: replacement
      }))
    });
    replaceAll(codeMirrorView);
    updateEditorAfterReplace();
    refreshFindMatches();
    return matchCount;
  }

  function scrollEditorToOffset(offset, options = {}) {
    const docLength = codeMirrorView ? codeMirrorView.state.doc.length : editorEl.value.length;
    const start = Math.max(0, Math.min(offset, docLength));
    const end = Math.max(
      start,
      Math.min(Number.isFinite(Number(options.selectionEnd)) ? Number(options.selectionEnd) : start, docLength)
    );
    if (codeMirrorView) {
      codeMirrorView.dispatch({
        selection: { anchor: start, head: end },
        effects: EditorView.scrollIntoView(start, { y: options.center === false ? 'start' : 'center' })
      });
    }
    syncPreviewToEditor();
  }

  function applyJumpTargetSelection(content, jumpTarget) {
    if (!jumpTarget || typeof jumpTarget !== 'object') return false;

    const docLength = String(content || '').length;
    const rawStart = Number(jumpTarget.start);
    const rawEnd = Number(jumpTarget.end);
    if (!Number.isFinite(rawStart)) return false;

    const start = Math.max(0, Math.min(rawStart, docLength));
    const end = Math.max(start, Math.min(Number.isFinite(rawEnd) ? rawEnd : start, docLength));
    editorEl.setSelectionRange(start, end);
    scrollEditorToOffset(start, { selectionEnd: end });
    return true;
  }

  function locateSearchOffset(content, query) {
    const normalizedContent = String(content || '').toLowerCase();
    const rawQuery = String(query || '').trim().toLowerCase();
    if (!rawQuery) return -1;

    const exactIndex = normalizedContent.indexOf(rawQuery);
    if (exactIndex !== -1) return exactIndex;

    const terms = rawQuery.split(/\s+/).filter(Boolean);
    for (const term of terms) {
      const termIndex = normalizedContent.indexOf(term);
      if (termIndex !== -1) return termIndex;
    }

    return -1;
  }

  function isGlobalSearchModalOpen() {
    return Boolean(searchModal && searchModal.style.display === 'block');
  }

  function isCommandPaletteModalOpen() {
    return Boolean(commandPaletteModal && commandPaletteModal.style.display === 'block');
  }

  function isCommandSurfaceOpen() {
    return isGlobalSearchModalOpen() || isCommandPaletteModalOpen() || webCaptureModal.style.display === 'block';
  }

  function createPaletteNoteItem(note, options = {}) {
    if (!note || !note.path) return null;
    return {
      kind: 'note',
      attachment: note.attachment || null,
      path: note.path,
      title: note.title || (note.metadata && note.metadata.title) || getCurrentSlug(note.path) || note.path,
      explanation: options.explanation || note.explanation || note.path || 'Note',
      snippet: options.snippet || note.snippet || note.path || '',
      matchedTerms: normalizeHighlightTerms(options.matchedTerms != null ? options.matchedTerms : note.matchedTerms),
      noteType: note.noteType || (note.metadata && note.metadata.noteType) || '',
      usedEnrichment: Boolean(note.usedEnrichment),
      enrichmentSource: note.enrichmentSource || null,
      jumpTarget: options.jumpTarget != null ? options.jumpTarget : note.jumpTarget || null,
      recent: Boolean(options.recent)
    };
  }

  function getCommandPaletteDefinitions(options = {}) {
    const editorAvailable = Boolean(currentPath && !editorEl.disabled);
    const historyAvailable = isHistoryAvailableForCurrentNote();
    const sidebarCollapsed = isSidebarCollapsed();
    const wrapEnabled = isEditorWrapEnabled();
    const lineNumbersEnabled = isEditorLineNumbersEnabled();

    let savedCommands = [];
    try {
      savedCommands = savedSearchStore.list(currentCollectionKey).map(entry => ({
        id: `saved-search-${entry.id}`,
        title: `Open Search: ${entry.name}`,
        explanation: 'Saved search',
        snippet: entry.query,
        keywords: ['saved', 'search', entry.name, entry.query],
        run: () => {
          if (entry.collection !== currentCollectionKey) return;
          openGlobalSearchModal();
          savedSearchSelect.value = entry.id;
          globalSearchInput.value = entry.query;
          updateSavedSearchButtons();
          void runGlobalSearch();
        }
      }));
    } catch (error) { log(error.message); }
    return [
      ...savedCommands,
      { id: 'pdf-index-status', title: 'Attachment Indexing Status', explanation: 'Command',
        snippet: 'Review attachment search processing, errors, and retry failed PDFs.', keywords: ['pdf', 'attachment', 'index', 'status', 'retry'],
        run: () => showPdfIndexStatus() },
      { id: 'capture-web-excerpt', title: 'Capture Web Excerpt', explanation: 'Command',
        snippet: 'Create a Markdown note with source title, URL, and capture time.', keywords: ['web', 'clip', 'excerpt', 'capture'],
        run: () => showWebCapture() },
      { id: 'capture-web-page', title: 'Capture Web Page', explanation: 'Command',
        snippet: 'Load a web page as editable Markdown, review it, then create a note.', keywords: ['web', 'page', 'clip', 'capture'],
        run: () => { showWebCapture(); document.getElementById('webCaptureUrl').focus(); } },
      {
        id: 'open-second-note', title: 'Open Second Note', explanation: 'Command',
        snippet: 'Edit another Markdown note beside the current note.', keywords: ['split', 'workspace', 'second', 'note'],
        run: () => secondaryWorkspace.show()
      },
      {
        id: 'new-note',
        title: 'New Note',
        explanation: 'Command',
        snippet: 'Create a new note in the current collection.',
        keywords: ['new', 'create', 'note'],
        shortcut: 'Ctrl+N',
        run: () => showNewNoteModal()
      },
      {
        id: 'quick-capture',
        title: 'Quick Capture',
        explanation: 'Command',
        snippet: 'Capture Markdown to Inbox or append to a note, then return to your previous app.',
        keywords: ['quick', 'capture', 'inbox', 'append'],
        run: () => window.api.openQuickCapture()
      },
      {
        id: 'open-home-note',
        title: 'Open Home',
        explanation: 'Command',
        snippet: 'Jump to the Home system note.',
        keywords: ['home', 'system', 'start', 'startup', 'note'],
        run: () => ensureHomeNoteOnStartup({ focusEditor: true })
      },
      {
        id: 'open-incomplete-tasks',
        title: 'Open Incomplete Tasks',
        explanation: 'Command',
        snippet: 'Jump to the Incomplete Tasks system note.',
        keywords: ['incomplete', 'tasks', 'todos', 'todo', 'notes', 'system'],
        run: () => openNote('__virtual__/incomplete-tasks.md', { focusEditor: true })
      },
      {
        id: 'open-daily-note',
        title: 'Open Today',
        explanation: 'Command',
        snippet: 'Create or reopen today’s note. Optionally uses Template: Daily Note.',
        keywords: ['daily', 'today', 'journal'],
        run: async () => {
          const collection = currentCollectionKey;
          if (!await persistDirtyEditorStateBeforeNavigation(null)) return;
          if (collection !== currentCollectionKey) return;
          const result = await window.api.openDailyNote();
          if (collection !== currentCollectionKey) return;
          await loadNotes({ preferredPath: result.path, focusEditor: true });
        }
      },
      {
        id: 'insert-timestamp',
        title: 'Insert Timestamp',
        explanation: 'Command',
        snippet: 'Insert the local date and time at the caret.',
        keywords: ['date', 'time', 'timestamp'],
        when: () => editorAvailable,
        run: () => {
          const start = editorEl.selectionStart;
          const text = window.NoteTemplates.expandTemplate('{{date}} {{time}}', '');
          codeMirrorView.dispatch({
            changes: { from: start, to: editorEl.selectionEnd, insert: text },
            selection: { anchor: start + text.length },
            scrollIntoView: true
          });
          beginStateRevision();
          updateGlobalDirty(true);
          saveBtn.disabled = false;
          renderPreview();
          scheduleAutosave();
          if (paneMode === 'preview') setPaneMode('source');
          editorEl.focus({ preventScroll: true });
        }
      },
      {
        id: 'open-diagnostics',
        title: 'Open Diagnostics',
        explanation: 'Command',
        snippet: 'Inspect index health and rebuild indexes if needed.',
        keywords: ['diagnostics', 'index', 'health', 'rebuild'],
        run: () => openDiagnosticsModal()
      },
      {
        id: 'open-markdown-reference',
        title: 'Open Manual',
        explanation: 'Command',
        snippet: 'Show Markdown syntax, features, commands, and keyboard shortcuts.',
        keywords: ['manual', 'markdown', 'syntax', 'reference', 'help', 'formatting', 'features', 'commands', 'shortcuts'],
        run: () => openMarkdownReferenceModal()
      },
      {
        id: 'toggle-mcp-server',
        title: 'Start / Stop MCP Server',
        explanation: 'Command',
        snippet: 'Toggle the localhost MCP server for external LLM clients.',
        keywords: ['mcp', 'server', 'llm', 'client', 'start', 'stop', 'tools'],
        run: async () => {
          if (!window.api || !window.api.getMcpStatus || !window.api.startMcpServer || !window.api.stopMcpServer) {
            log('MCP controls are unavailable');
            return;
          }

          const status = await window.api.getMcpStatus();
          const nextStatus = status && status.running
            ? await window.api.stopMcpServer()
            : await window.api.startMcpServer();

          if (nextStatus && nextStatus.running) {
            setAutosaveStatus('MCP server running', { allowConflictOverride: true });
            log(`MCP server running: ${nextStatus.url}`); // The other URLs can contain the token.
            openMcpConfigModal(nextStatus);
          } else {
            setAutosaveStatus('MCP server stopped', { allowConflictOverride: true });
            log('MCP server stopped');
          }
        }
      },
      {
        id: 'find-in-note',
        title: 'Find In Note',
        explanation: 'Command',
        snippet: 'Search within the current note.',
        keywords: ['find', 'search', 'note'],
        shortcut: 'Ctrl+F',
        when: () => editorAvailable,
        run: () => openFindBar('find')
      },
      {
        id: 'ask-openai', title: 'Ask OpenAI', explanation: 'Command',
        snippet: 'Send selected text or the whole note with a prompt, then optionally insert the response.',
        keywords: ['ai', 'prompt', 'summarize', 'openai'],
        when: () => Boolean(currentPath) && !editorEl.disabled,
        run: askOpenAi
      },
      {
        id: 'copy-note-markdown',
        title: 'Copy Note as Markdown',
        explanation: 'Command',
        snippet: 'Copy the full current Markdown body, including unsaved edits.',
        keywords: ['copy', 'markdown', 'share', 'clipboard'],
        when: () => Boolean(currentPath),
        run: async () => {
          await window.api.copyText(editorEl.value);
          setAutosaveStatus('Markdown copied');
        }
      },
      ...['html', 'pdf'].map(format => ({
        id: `export-note-${format}`, title: `Export Note as ${format.toUpperCase()}`, explanation: 'Command',
        snippet: 'Export the current Markdown, including unsaved edits, to a portable document.',
        keywords: ['export', 'share', 'document', format], when: () => Boolean(currentPath),
        run: async () => {
          try {
            const result = await window.api.exportNote({ format, path: currentPath, collection: currentCollectionKey,
              title: noteTitleEl.textContent, content: editorEl.value });
            if (!result.canceled) setAutosaveStatus(result.warnings.length ? `Exported with ${result.warnings.length} detail(s); see the document footer.` : 'Note exported');
          } catch (error) { setAutosaveStatus(`Export failed: ${error.message}`); }
        }
      })),
      {
        id: 'copy-note-formatted',
        title: 'Copy Note as Formatted Text',
        explanation: 'Command',
        snippet: 'Copy headings, lists, tables, and code for pasting into documents or email.',
        keywords: ['copy', 'formatted', 'rich', 'share', 'clipboard'],
        when: () => Boolean(currentPath),
        run: async () => {
          await window.api.copyFormattedNote(editorEl.value);
          setAutosaveStatus('Formatted note copied');
        }
      },
      {
        id: 'jump-to-heading',
        title: 'Jump to Heading',
        explanation: 'Command',
        snippet: 'Filter headings and jump to a section in the current note.',
        keywords: ['heading', 'outline', 'section', 'jump'],
        when: () => editorAvailable,
        run: () => openCommandPaletteModal('headings')
      },
      {
        id: 'insert-template',
        title: 'Insert Template',
        explanation: 'Command',
        snippet: 'Insert a Template: note with title, date, and time variables.',
        keywords: ['template', 'insert', 'snippet'],
        when: () => editorAvailable,
        run: async () => {
          const sourcePath = currentPath;
          const sourceCollection = currentCollectionKey;
          const response = await window.api.listNotes();
          const notes = Array.isArray(response) ? response : (response.notes || []);
          if (sourcePath !== currentPath || sourceCollection !== currentCollectionKey) return;
          templatePaletteNotes = notes.filter(note => window.NoteTemplates.templateName(note.title) !== null);
          openCommandPaletteModal('templates');
        }
      },
      {
        id: 'save-note-as-template',
        title: 'Save Note as Template',
        explanation: 'Command',
        snippet: 'Create an editable Template: note from the current Markdown, preserving variables.',
        keywords: ['template', 'save', 'create', 'snippet'],
        when: () => editorAvailable,
        run: async () => {
          const title = noteTitleEl.textContent.trim();
          const name = window.NoteTemplates.templateName(title) || title;
          await window.api.createNote(`Template: ${name}`, editorEl.value);
          setAutosaveStatus('Template saved. Use Insert Template to reuse it.');
        }
      },
      {
        id: 'replace-in-note',
        title: 'Replace In Note',
        explanation: 'Command',
        snippet: 'Find and replace within the current note.',
        keywords: ['replace', 'find', 'note'],
        shortcut: 'Ctrl+H',
        when: () => editorAvailable,
        run: () => openFindBar('replace')
      },
      {
        id: 'open-note-history',
        title: 'Open Note History',
        explanation: 'Command',
        snippet: 'Browse and restore local revisions for the current note.',
        keywords: ['history', 'revisions', 'restore', 'versions'],
        shortcut: 'Ctrl+Shift+H',
        when: () => historyAvailable,
        run: () => openNoteHistoryModal()
      },
      {
        id: 'open-deleted-notes',
        title: 'Open Deleted Notes',
        explanation: 'Command',
        snippet: 'Browse and restore notes deleted in the last 30 days.',
        keywords: ['deleted', 'trash', 'restore', 'history', 'recover'],
        run: () => openDeletedNotesModal()
      },
      {
        id: 'toggle-wrap',
        title: wrapEnabled ? 'Turn Word Wrap Off' : 'Turn Word Wrap On',
        explanation: 'Command',
        snippet: wrapEnabled ? 'Show long lines without wrapping.' : 'Wrap long lines in the editor.',
        keywords: ['wrap', 'word wrap', 'editor'],
        when: () => editorAvailable,
        run: () => {
          toggleEditorWrap();
          editorEl.focus({ preventScroll: true });
        }
      },
      {
        id: 'toggle-line-numbers',
        title: lineNumbersEnabled ? 'Hide Line Numbers' : 'Show Line Numbers',
        explanation: 'Command',
        snippet: lineNumbersEnabled ? 'Hide editor line numbers.' : 'Show editor line numbers.',
        keywords: ['line', 'numbers', 'gutter', 'editor'],
        when: () => editorAvailable,
        run: () => {
          toggleEditorLineNumbers();
          editorEl.focus({ preventScroll: true });
        }
      },
      {
        id: 'toggle-sidebar',
        title: sidebarCollapsed ? 'Show Sidebar' : 'Hide Sidebar',
        explanation: 'Command',
        snippet: sidebarCollapsed ? 'Expand the note list sidebar.' : 'Collapse the note list sidebar.',
        keywords: ['sidebar', 'collapse', 'expand', 'notes list'],
        run: () => {
          toggleSidebarCollapsed();
          if (!editorEl.disabled) {
            editorEl.focus({ preventScroll: true });
          }
        }
      }
    ].filter(command => options.includeUnavailable || !command.when || command.when());
  }

  function scoreCommandPaletteMatch(command, normalizedQuery, terms) {
    const title = String(command.title || '').toLowerCase();
    const explanation = String(command.explanation || '').toLowerCase();
    const snippet = String(command.snippet || '').toLowerCase();
    const keywords = Array.isArray(command.keywords) ? command.keywords.join(' ').toLowerCase() : '';
    const haystack = `${title}\n${explanation}\n${snippet}\n${keywords}`;

    if (!terms.every(term => haystack.includes(term))) return -1;

    let score = 0;
    if (title === normalizedQuery) score += 120;
    else if (title.startsWith(normalizedQuery)) score += 80;
    else if (title.includes(normalizedQuery)) score += 50;

    for (const term of terms) {
      if (title.startsWith(term)) score += 18;
      else if (title.includes(term)) score += 12;
      else if (keywords.includes(term)) score += 7;
      else if (snippet.includes(term) || explanation.includes(term)) score += 4;
    }

    return score;
  }

  function buildCommandPaletteCommandItems(query = '') {
    const normalizedQuery = String(query || '').trim().toLowerCase();
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);

    return getCommandPaletteDefinitions()
      .map((command, index) => ({
        command,
        index,
        score: terms.length ? scoreCommandPaletteMatch(command, normalizedQuery, terms) : 0
      }))
      .filter(entry => !terms.length || entry.score >= 0)
      .sort((a, b) => {
        if (terms.length && b.score !== a.score) return b.score - a.score;
        return a.index - b.index;
      })
      .map(({ command }) => ({
        kind: 'command',
        title: command.title,
        explanation: command.explanation,
        snippet: command.snippet,
        matchedTerms: terms,
        shortcut: command.shortcut || '',
        actionId: command.id,
        execute: command.run
      }));
  }

  function buildRecentNotePaletteItems(limit = 6) {
    const recentViews = getCurrentCollectionRecentViews();
    const rankedNotes = (Array.isArray(notesCache) ? notesCache : [])
      .filter(note => note && note.path)
      .map((note, index) => ({
        note,
        index,
        viewedAt: Number(recentViews[note.path] || 0)
      }))
      .sort((a, b) => {
        if (b.viewedAt !== a.viewedAt) return b.viewedAt - a.viewedAt;
        return a.index - b.index;
      });

    const hasActualRecentViews = rankedNotes.some(entry => entry.viewedAt > 0);
    const selectedNotes = (hasActualRecentViews
      ? rankedNotes.filter(entry => entry.viewedAt > 0)
      : rankedNotes
    ).slice(0, limit);

    return selectedNotes
      .map(({ note, viewedAt }) => createPaletteNoteItem(note, {
        explanation: viewedAt > 0 ? 'Recent note' : 'Note',
        snippet: note.path || '',
        recent: viewedAt > 0
      }))
      .filter(Boolean);
  }

  function buildSearchPaletteNoteItems(results) {
    return sortSearchResultsBySidebarOrder(results || [])
      .map(result => createPaletteNoteItem(result, {
        explanation: result.explanation || 'Note',
        snippet: result.snippet || result.path || '',
        matchedTerms: result.matchedTerms,
        jumpTarget: result.jumpTarget || null
      }))
      .filter(Boolean);
  }

  function buildDefaultSearchSections() {
    const recentNoteItems = buildRecentNotePaletteItems();
    return recentNoteItems.length
      ? [{ label: 'Recent Notes', items: recentNoteItems }]
      : [];
  }

  function buildSearchResultSections(noteResults) {
    const noteItems = buildSearchPaletteNoteItems(noteResults);
    return noteItems.length
      ? [{ label: 'Notes', items: noteItems }]
      : [];
  }

  function buildCommandPaletteSections(query = '') {
    if (commandPaletteMode === 'templates') {
      const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
      const items = templatePaletteNotes
        .filter(note => terms.every(term => note.title.toLowerCase().includes(term)))
        .map(note => ({
          kind: 'command',
          title: window.NoteTemplates.templateName(note.title) || note.title,
          explanation: 'Template',
          snippet: note.path,
          matchedTerms: terms,
          execute: async () => {
            const sourcePath = currentPath;
            const sourceCollection = currentCollectionKey;
            const contentBefore = editorEl.value;
            const start = editorEl.selectionStart;
            const end = editorEl.selectionEnd;
            const template = await window.api.readNote(note.path);
            if (sourcePath !== currentPath || sourceCollection !== currentCollectionKey || contentBefore !== editorEl.value) {
              throw new Error('The note changed while loading the template. Please try again.');
            }
            const text = window.NoteTemplates.expandTemplate(template.content, noteTitleEl.textContent.trim());
            codeMirrorView.dispatch({
              changes: { from: start, to: end, insert: text },
              selection: { anchor: start + text.length },
              scrollIntoView: true
            });
            beginStateRevision();
            updateGlobalDirty(true);
            saveBtn.disabled = false;
            renderPreview();
            scheduleAutosave();
            if (paneMode === 'preview') setPaneMode('source');
            editorEl.focus({ preventScroll: true });
          }
        }));
      return items.length ? [{ label: 'Markdown templates', items }] : [];
    }
    if (commandPaletteMode === 'headings') {
      const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
      const items = window.NoteHeadings.extractHeadings(editorEl.value, mdInstance)
        .filter(heading => terms.every(term => heading.title.toLowerCase().includes(term)))
        .map(heading => ({
          kind: 'command',
          title: heading.title,
          explanation: `Heading ${heading.level}`,
          snippet: `Line ${heading.line}`,
          matchedTerms: terms,
          execute: () => {
            if (paneMode === 'preview') setPaneMode('source');
            applyJumpTargetSelection(editorEl.value, { start: heading.start, end: heading.start });
            editorEl.focus({ preventScroll: true });
          }
        }));
      return items.length ? [{ label: 'Headings in this note', items }] : [];
    }
    const commandItems = buildCommandPaletteCommandItems(query);
    return commandItems.length
      ? [{ label: query ? 'Commands' : 'Available Commands', items: commandItems }]
      : [];
  }

  function renderSearchLikeResults(resultsEl, sections, state = {}, options = {}) {
    const setItems = typeof options.setItems === 'function' ? options.setItems : () => {};
    const getActiveIndex = typeof options.getActiveIndex === 'function' ? options.getActiveIndex : () => 0;
    const setActiveIndex = typeof options.setActiveIndex === 'function' ? options.setActiveIndex : () => {};
    const onActivate = typeof options.onActivate === 'function' ? options.onActivate : (async () => {});

    const normalizedSections = (Array.isArray(sections) ? sections : [])
      .filter(section => section && Array.isArray(section.items) && section.items.length);

    const items = normalizedSections.flatMap(section => section.items);
    setItems(items);
    const activeIndex = Math.min(getActiveIndex(), Math.max(items.length - 1, 0));
    setActiveIndex(activeIndex);

    if (state.loading) {
      resultsEl.innerHTML = `<div class="search-result-empty">${escapeHtml(state.loadingMessage || 'Searching...')}</div>`;
      return;
    }

    if (!normalizedSections.length) {
      resultsEl.innerHTML = `<div class="search-result-empty">${escapeHtml(state.emptyMessage || 'No matches found.')}</div>`;
      return;
    }

    resultsEl.innerHTML = '';
    let itemIndex = 0;
    normalizedSections.forEach(section => {
      const sectionLabel = document.createElement('div');
      sectionLabel.className = 'search-results-section-label';
      sectionLabel.textContent = section.label || 'Results';
      resultsEl.appendChild(sectionLabel);

      section.items.forEach(item => {
        const currentIndex = itemIndex++;
        const badges = [];
        const highlightTerms = normalizeHighlightTerms(item.matchedTerms);

        if (item.kind === 'command') {
          badges.push('<span class="search-result-badge command-type">Command</span>');
          if (item.shortcut) {
            badges.push(`<span class="search-result-badge shortcut">${escapeHtml(item.shortcut)}</span>`);
          }
        } else {
          if (item.recent) {
            badges.push('<span class="search-result-badge recent">Recent</span>');
          }
          if (item.noteType) {
            badges.push(`<span class="search-result-badge note-type">${escapeHtml(item.noteType)}</span>`);
          }
          if (item.usedEnrichment) {
            const enrichmentLabel = {
              alias: 'Alias',
              keyword: 'Keyword',
              summary: 'Summary',
              support: 'Enriched'
            }[item.enrichmentSource || 'support'] || 'Enriched';
            badges.push(`<span class="search-result-badge enrichment">${escapeHtml(enrichmentLabel)}</span>`);
          }
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `search-result-item${currentIndex === activeIndex ? ' active' : ''}`;
        btn.dataset.searchIndex = String(currentIndex);
        btn.innerHTML = `
          <div class="search-result-heading">
            <div class="search-result-title">${highlightSearchText(item.title || item.path || '', highlightTerms)}</div>
            <div class="search-result-badges">${badges.join('')}</div>
          </div>
          <div class="search-result-reason">${escapeHtml(item.explanation || '')}</div>
          <div class="search-result-snippet">${highlightSearchText(item.snippet || '', highlightTerms)}</div>
        `;
        btn.addEventListener('mouseenter', () => {
          setActiveIndex(currentIndex);
          if (typeof options.updateActiveState === 'function') {
            options.updateActiveState();
          }
        });
        btn.addEventListener('mousedown', (e) => {
          e.preventDefault();
        });
        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          await onActivate(item);
        });
        resultsEl.appendChild(btn);
      });
    });
  }

  function openGlobalSearchModal() {
    closeCommandPaletteModal();
    if (!searchModal) return;
    searchModal.style.display = 'block';
    refreshSavedSearchOptions();
    void runGlobalSearch();
    requestAnimationFrame(() => {
      globalSearchInput.focus();
      globalSearchInput.select();
    });
  }

  function closeGlobalSearchModal() {
    if (!searchModal) return;
    searchModal.style.display = 'none';
    savedSearchForm.hidden = true;
    savedSearchFormRevision += 1;
    savedSearchSelect.value = '';
    savedSearchFeedback.textContent = '';
    globalSearchInput.value = '';
    globalSearchItems = [];
    globalSearchActiveIndex = 0;
    globalSearchRequestId += 1;
    renderGlobalSearchResults([], {
      emptyMessage: 'Type to search notes, or browse recent notes.'
    });
  }

  function updateSavedSearchButtons() {
    const selected = Boolean(savedSearchSelect.value);
    document.getElementById('editSearchBtn').disabled = !selected;
    document.getElementById('deleteSearchBtn').disabled = !selected;
  }

  function refreshSavedSearchOptions(selectedId = savedSearchSelect.value) {
    savedSearchSelect.replaceChildren(new Option('Saved searches…', ''));
    try {
      for (const entry of savedSearchStore.list(currentCollectionKey)) {
        savedSearchSelect.add(new Option(entry.name, entry.id));
      }
      savedSearchSelect.value = selectedId;
      updateSavedSearchButtons();
    } catch (error) {
      savedSearchFeedback.textContent = error.message;
      updateSavedSearchButtons();
    }
  }

  function showSavedSearchForm(edit = false) {
    savedSearchFormRevision += 1;
    try {
      const entry = edit ? savedSearchStore.list(currentCollectionKey).find(item => item.id === savedSearchSelect.value) : null;
      editingSavedSearchId = entry ? entry.id : null;
      savedSearchFormCollection = currentCollectionKey;
      savedSearchName.value = entry ? entry.name : '';
      savedSearchQuery.value = entry ? entry.query : globalSearchInput.value;
      savedSearchFeedback.textContent = '';
      savedSearchForm.hidden = false;
      savedSearchName.focus();
    } catch (error) { savedSearchFeedback.textContent = error.message; }
  }

  savedSearchSelect.addEventListener('change', () => {
    savedSearchForm.hidden = true;
    updateSavedSearchButtons();
    try {
      const entry = savedSearchStore.list(currentCollectionKey).find(item => item.id === savedSearchSelect.value);
      if (!entry) return;
      globalSearchInput.value = entry.query;
      void runGlobalSearch();
      globalSearchInput.focus();
    } catch (error) { savedSearchFeedback.textContent = error.message; }
  });
  document.getElementById('saveSearchBtn').addEventListener('click', () => showSavedSearchForm());
  document.getElementById('editSearchBtn').addEventListener('click', () => showSavedSearchForm(true));
  document.getElementById('cancelSaveSearchBtn').addEventListener('click', () => {
    savedSearchFormRevision += 1;
    savedSearchForm.hidden = true;
    globalSearchInput.focus();
  });
  document.getElementById('deleteSearchBtn').addEventListener('click', () => {
    try {
      savedSearchStore.remove(currentCollectionKey, savedSearchSelect.value);
      savedSearchForm.hidden = true;
      refreshSavedSearchOptions('');
      savedSearchFeedback.textContent = 'Saved search deleted. Current results remain available.';
      globalSearchInput.focus();
    } catch (error) { savedSearchFeedback.textContent = error.message; }
  });
  savedSearchForm.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      savedSearchFormRevision += 1;
      event.preventDefault();
      event.stopPropagation();
      savedSearchForm.hidden = true;
      globalSearchInput.focus();
    }
  });
  savedSearchForm.addEventListener('submit', async event => {
    event.preventDefault();
    const collection = savedSearchFormCollection;
    const revision = savedSearchFormRevision;
    const id = editingSavedSearchId;
    const name = savedSearchName.value;
    const query = savedSearchQuery.value.trim();
    const submit = document.getElementById('confirmSaveSearchBtn');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      // Validate filter syntax through the authoritative search implementation.
      await window.api.search(query);
      if (collection !== currentCollectionKey || savedSearchForm.hidden || revision !== savedSearchFormRevision) return;
      const entry = savedSearchStore.save(collection, { id, name, query });
      savedSearchForm.hidden = true;
      refreshSavedSearchOptions(entry.id);
      globalSearchInput.value = entry.query;
      savedSearchFeedback.textContent = 'Saved search stored';
      void runGlobalSearch();
      globalSearchInput.focus();
    } catch (error) { savedSearchFeedback.textContent = error.message; }
    finally { submit.disabled = false; }
  });

  function renderGlobalSearchResults(sections, state = {}) {
    renderSearchLikeResults(globalSearchResults, sections, state, {
      setItems: (items) => { globalSearchItems = items; },
      getActiveIndex: () => globalSearchActiveIndex,
      setActiveIndex: (index) => { globalSearchActiveIndex = index; },
      updateActiveState: () => updateGlobalSearchActiveState(),
      onActivate: activateGlobalSearchResult
    });
  }

  function updateGlobalSearchActiveState() {
    if (!globalSearchResults) return;
    const buttons = globalSearchResults.querySelectorAll('.search-result-item');
    buttons.forEach((btn, index) => {
      btn.classList.toggle('active', index === globalSearchActiveIndex);
    });
    const activeButton = buttons[globalSearchActiveIndex];
    if (activeButton) {
      activeButton.scrollIntoView({ block: 'nearest' });
    }
  }

  async function runGlobalSearch(options = {}) {
    const query = globalSearchInput.value.trim();
    const requestId = ++globalSearchRequestId;

    if (!query) {
      renderGlobalSearchResults(buildDefaultSearchSections(), {
        emptyMessage: 'Type to search notes.'
      });
      return;
    }

    if (!options.background) {
      renderGlobalSearchResults([], { loading: true, loadingMessage: 'Searching notes...' });
    }
    try {
      const response = await window.api.search(query);
      if (requestId !== globalSearchRequestId) return;
      renderGlobalSearchResults(buildSearchResultSections(response.results || []), {
        emptyMessage: 'No notes match.'
      });
    } catch (error) {
      if (requestId !== globalSearchRequestId) return;
      log('global search error: ' + error.message);
      renderGlobalSearchResults(buildSearchResultSections([]), {
        emptyMessage: error.message || 'Search failed.'
      });
    }
  }

  async function activateGlobalSearchResult(item) {
    if (!item) return;
    const query = globalSearchInput.value.trim();
    const persisted = await persistDirtyEditorStateBeforeSearchNavigation();
    if (!persisted) return;
    if (item.attachment) {
      await window.api.openPdfAttachment(item.attachment.path, item.attachment.page);
      closeGlobalSearchModal();
      return;
    }
    closeGlobalSearchModal();
    const revision = beginStateRevision();
    await loadNotes({
      revision,
      preferredPath: item.path,
      openNoteOptions: {
        jumpTarget: item.jumpTarget || null,
        searchQuery: query,
        skipPendingSave: true
      }
    });
    editorEl.focus();
  }

  async function openGlobalSearchSelection(index = globalSearchActiveIndex) {
    const item = globalSearchItems[index] || globalSearchItems[0];
    await activateGlobalSearchResult(item);
  }

  function openCommandPaletteModal(mode = 'commands') {
    closeGlobalSearchModal();
    if (!commandPaletteModal) return;
    commandPaletteMode = mode;
    commandPaletteInput.placeholder = mode === 'headings' ? 'Find a heading…'
      : mode === 'templates' ? 'Find a template…' : 'Type to filter commands…';
    commandPaletteModal.style.display = 'block';
    commandPaletteActiveIndex = 0;
    renderCommandPaletteResults(buildCommandPaletteSections(''), {
      emptyMessage: mode === 'headings' ? 'This note has no headings.'
        : mode === 'templates' ? 'No templates. Save Note as Template or create a note titled Template: Name.'
          : 'No commands available.'
    });
    requestAnimationFrame(() => {
      commandPaletteInput.focus();
      commandPaletteInput.select();
    });
  }

  function closeCommandPaletteModal() {
    if (!commandPaletteModal) return;
    commandPaletteModal.style.display = 'none';
    commandPaletteMode = 'commands';
    commandPaletteInput.value = '';
    commandPaletteItems = [];
    commandPaletteActiveIndex = 0;
    renderCommandPaletteResults([], {
      emptyMessage: 'Type to filter commands.'
    });
  }

  function renderCommandPaletteResults(sections, state = {}) {
    renderSearchLikeResults(commandPaletteResults, sections, state, {
      setItems: (items) => { commandPaletteItems = items; },
      getActiveIndex: () => commandPaletteActiveIndex,
      setActiveIndex: (index) => { commandPaletteActiveIndex = index; },
      updateActiveState: () => updateCommandPaletteActiveState(),
      onActivate: activateCommandPaletteItem
    });
  }

  function updateCommandPaletteActiveState() {
    if (!commandPaletteResults) return;
    const buttons = commandPaletteResults.querySelectorAll('.search-result-item');
    buttons.forEach((btn, index) => {
      btn.classList.toggle('active', index === commandPaletteActiveIndex);
    });
    const activeButton = buttons[commandPaletteActiveIndex];
    if (activeButton) {
      activeButton.scrollIntoView({ block: 'nearest' });
    }
  }

  function runCommandPalette() {
    const query = String(commandPaletteInput && commandPaletteInput.value || '').trim();
    commandPaletteActiveIndex = 0;
    renderCommandPaletteResults(buildCommandPaletteSections(query), {
      emptyMessage: commandPaletteMode === 'headings'
        ? (query ? 'No headings match.' : 'This note has no headings.')
        : commandPaletteMode === 'templates'
          ? (query ? 'No templates match.' : 'No templates. Save Note as Template or create a note titled Template: Name.')
          : (query ? 'No commands match.' : 'No commands available.')
    });
  }

  async function activateCommandPaletteItem(item) {
    if (!item) return;
    closeCommandPaletteModal();
    if (typeof item.execute === 'function') {
      try {
        await item.execute();
      } catch (error) {
        log('Command failed: ' + error.message);
        setAutosaveStatus(error.message);
      }
    }
  }

  async function openCommandPaletteSelection(index = commandPaletteActiveIndex) {
    const item = commandPaletteItems[index] || commandPaletteItems[0];
    await activateCommandPaletteItem(item);
  }

  if (findInput) {
    findInput.addEventListener('input', () => refreshFindMatches());
    findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        stepFindMatchWithOptions(e.shiftKey ? -1 : 1, {
          focusEditor: false,
          focusControl: true
        });
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeFindBar();
      }
    });
  }

  if (replaceInput) {
    replaceInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) {
          replaceAllMatches();
        } else {
          replaceCurrentMatch();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeFindBar();
      }
    });
  }

  if (findPrevBtn) findPrevBtn.addEventListener('click', () => stepFindMatchWithOptions(-1, { focusEditor: false }));
  if (findNextBtn) findNextBtn.addEventListener('click', () => stepFindMatchWithOptions(1, { focusEditor: false }));
  if (replaceBtn) replaceBtn.addEventListener('click', () => replaceCurrentMatch());
  if (replaceAllBtn) replaceAllBtn.addEventListener('click', () => replaceAllMatches());
  if (findCloseBtn) findCloseBtn.addEventListener('click', () => closeFindBar());

  if (globalSearchInput) {
    globalSearchInput.addEventListener('input', () => {
      runGlobalSearch();
    });
    globalSearchInput.addEventListener('keydown', async (e) => {
      if (e.key === 'ArrowDown' && globalSearchItems.length) {
        e.preventDefault();
        globalSearchActiveIndex = (globalSearchActiveIndex + 1) % globalSearchItems.length;
        updateGlobalSearchActiveState();
      } else if (e.key === 'ArrowUp' && globalSearchItems.length) {
        e.preventDefault();
        globalSearchActiveIndex = (globalSearchActiveIndex - 1 + globalSearchItems.length) % globalSearchItems.length;
        updateGlobalSearchActiveState();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        await openGlobalSearchSelection();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeGlobalSearchModal();
      }
    });
  }

  if (commandPaletteInput) {
    commandPaletteInput.addEventListener('input', () => {
      runCommandPalette();
    });
    commandPaletteInput.addEventListener('keydown', async (e) => {
      if (e.key === 'ArrowDown' && commandPaletteItems.length) {
        e.preventDefault();
        commandPaletteActiveIndex = (commandPaletteActiveIndex + 1) % commandPaletteItems.length;
        updateCommandPaletteActiveState();
      } else if (e.key === 'ArrowUp' && commandPaletteItems.length) {
        e.preventDefault();
        commandPaletteActiveIndex = (commandPaletteActiveIndex - 1 + commandPaletteItems.length) % commandPaletteItems.length;
        updateCommandPaletteActiveState();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        await openCommandPaletteSelection();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeCommandPaletteModal();
      }
    });
  }

  if (searchModal) {
    searchModal.addEventListener('click', (e) => {
      if (e.target === searchModal) closeGlobalSearchModal();
    });
  }

  if (commandPaletteModal) {
    commandPaletteModal.addEventListener('click', (e) => {
      if (e.target === commandPaletteModal) closeCommandPaletteModal();
    });
  }

  function formatRevisionTimestamp(isoValue) {
    const timestamp = Date.parse(isoValue || '');
    if (!Number.isFinite(timestamp)) return 'Unknown time';
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit'
    }).format(new Date(timestamp));
  }

  function formatRevisionByteSize(byteSize) {
    const size = Number(byteSize || 0);
    if (!Number.isFinite(size) || size <= 0) return '0 B';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  function getByteSizeForText(value) {
    return new TextEncoder().encode(String(value || '')).length;
  }

  function nextPaint() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }

  function formatRevisionReason(reason) {
    if (reason === 'restore-backup') return 'Restore backup';
    if (reason === 'update') return 'Saved version';
    return String(reason || 'Revision');
  }

  function setHistoryFeedback(message, options = {}) {
    const target = options.target === 'action' ? historyActionFeedbackEl : historyFeedbackEl;
    if (!target) return;
    target.textContent = String(message || '');
    target.className = 'history-feedback';
    if (options.kind === 'error') {
      target.classList.add('error');
    } else if (options.kind === 'success') {
      target.classList.add('success');
    }
  }

  function clearHistoryFeedback() {
    setHistoryFeedback('');
    setHistoryFeedback('', { target: 'action' });
  }

  function normalizeHistoryListResponse(response) {
    if (Array.isArray(response)) {
      return { ok: true, revisions: response };
    }
    if (response && response.ok === true && Array.isArray(response.revisions)) {
      return response;
    }
    return {
      ok: false,
      error: (response && response.error) || 'Failed to load note history'
    };
  }

  function normalizeHistoryRevisionResponse(response) {
    if (response && response.ok === true && response.revision) {
      return response;
    }
    if (response && response.revisionId && response.content != null) {
      return { ok: true, revision: response };
    }
    return {
      ok: false,
      error: (response && response.error) || 'Failed to load note revision'
    };
  }

  function renderHistoryPreview(revision) {
    noteHistorySelectedRevision = revision || null;
    if (!historyPreviewMetaEl || !historyPreviewContentEl) return;

    if (!revision) {
      historyPreviewMetaEl.innerHTML = '';
      historyPreviewContentEl.textContent = 'Select a revision to preview it.';
      return;
    }

    historyPreviewMetaEl.innerHTML = `
      <div><strong>${escapeHtml(formatRevisionTimestamp(revision.createdAt))}</strong></div>
      <div>${escapeHtml(formatRevisionReason(revision.reason))} • ${escapeHtml(formatRevisionByteSize(revision.byteSize))}</div>
      <div>${escapeHtml(revision.title || noteTitleEl.textContent || currentPath || '')}</div>
    `;
    historyPreviewContentEl.textContent = String(revision.content || '');
  }

  function renderHistoryList() {
    if (!historyListEl) return;

    if (!noteHistoryItems.length) {
      historyListEl.innerHTML = '<div class="history-empty">No saved revisions yet for this note.</div>';
      if (historyRestoreBtn) historyRestoreBtn.disabled = true;
      renderHistoryPreview(null);
      return;
    }

    historyListEl.innerHTML = '';
    noteHistoryItems.forEach((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `history-entry${item.revisionId === noteHistorySelectedRevisionId ? ' active' : ''}`;
      const reasonClass = item.reason === 'update'
        ? 'reason-update'
        : item.reason === 'restore-backup'
          ? 'reason-restore-backup'
          : item.reason === 'delete'
            ? 'reason-delete'
          : 'reason-other';
      button.innerHTML = `
        <div class="history-entry-time">${escapeHtml(formatRevisionTimestamp(item.createdAt))}</div>
        <div class="history-entry-meta">
          <span class="history-entry-badge ${reasonClass}">${escapeHtml(formatRevisionReason(item.reason))}</span>
          <span class="history-entry-badge reason-other">${escapeHtml(formatRevisionByteSize(item.byteSize))}</span>
        </div>
        <div class="history-entry-preview">${escapeHtml(item.preview || 'No preview available')}</div>
      `;
      button.addEventListener('click', async () => {
        await selectNoteHistoryRevision(item.revisionId);
      });
      historyListEl.appendChild(button);
    });

    if (historyRestoreBtn) {
      historyRestoreBtn.disabled = !noteHistorySelectedRevisionId || noteHistoryBusy;
    }
  }

  async function selectNoteHistoryRevision(revisionId) {
    if (!revisionId || !currentPath) return;
    noteHistorySelectedRevisionId = revisionId;
    renderHistoryList();
    renderHistoryPreview(null);
    setHistoryFeedback('Loading revision preview...');

    const requestId = ++noteHistoryRequestId;
    const response = normalizeHistoryRevisionResponse(
      await window.api.readNoteRevision(currentPath, revisionId)
    );

    if (requestId !== noteHistoryRequestId || !window.__noteHistoryModalOpen) return;

    if (!response.ok) {
      noteHistorySelectedRevision = null;
      renderHistoryPreview(null);
      setHistoryFeedback(response.error, { kind: 'error' });
      return;
    }

    renderHistoryPreview(response.revision);
    clearHistoryFeedback();
  }

  async function loadNoteHistory(options = {}) {
    if (!currentPath || !historyModal) return;

    noteHistoryBusy = true;
    if (historyRefreshBtn) historyRefreshBtn.disabled = true;
    if (historyRestoreBtn) historyRestoreBtn.disabled = true;
    setHistoryFeedback('Loading note history...');
    setHistoryFeedback('', { target: 'action' });

    const requestId = ++noteHistoryRequestId;
    const response = normalizeHistoryListResponse(await window.api.listNoteHistory(currentPath));

    if (requestId !== noteHistoryRequestId || !window.__noteHistoryModalOpen) return;

    noteHistoryBusy = false;
    if (historyRefreshBtn) historyRefreshBtn.disabled = false;

    if (!response.ok) {
      noteHistoryItems = [];
      noteHistorySelectedRevisionId = null;
      noteHistorySelectedRevision = null;
      renderHistoryList();
      setHistoryFeedback(response.error, { kind: 'error' });
      return;
    }

    noteHistoryItems = response.revisions || [];
    const preserveSelected =
      options.preserveSelection === true &&
      noteHistorySelectedRevisionId &&
      noteHistoryItems.some(item => item.revisionId === noteHistorySelectedRevisionId);
    noteHistorySelectedRevisionId = preserveSelected
      ? noteHistorySelectedRevisionId
      : (noteHistoryItems[0] ? noteHistoryItems[0].revisionId : null);
    renderHistoryList();

    if (!noteHistorySelectedRevisionId) {
      clearHistoryFeedback();
      return;
    }

    await selectNoteHistoryRevision(noteHistorySelectedRevisionId);
  }

  function closeNoteHistoryModal(options = {}) {
    if (!historyModal) return;
    historyModal.style.display = 'none';
    window.__noteHistoryModalOpen = false;
    noteHistoryBusy = false;
    if (options.preserveState === false) {
      noteHistoryItems = [];
      noteHistorySelectedRevisionId = null;
      noteHistorySelectedRevision = null;
      renderHistoryPreview(null);
      renderHistoryList();
    }
    clearHistoryFeedback();
  }

  async function openNoteHistoryModal() {
    if (!isHistoryAvailableForCurrentNote() || !historyModal) return;

    historyModal.style.display = 'block';
    window.__noteHistoryModalOpen = true;
    if (historyModalSubtitle) {
      historyModalSubtitle.textContent = `${noteTitleEl.textContent || 'Current note'} • ${currentPath}`;
    }
    noteHistoryItems = [];
    noteHistorySelectedRevisionId = null;
    noteHistorySelectedRevision = null;
    renderHistoryList();
    renderHistoryPreview(null);
    clearHistoryFeedback();
    await loadNoteHistory();
  }

  async function restoreSelectedNoteHistoryRevision() {
    if (!currentPath || !noteHistorySelectedRevisionId) return;
    const restoringDuringRecovery = Boolean(saveConflictState || pendingExternalChange);
    if (dirty && !restoringDuringRecovery) {
      setHistoryFeedback('Save or resolve current edits before restoring a prior revision.', {
        target: 'action',
        kind: 'error'
      });
      return;
    }

    noteHistoryBusy = true;
    if (historyRefreshBtn) historyRefreshBtn.disabled = true;
    if (historyRestoreBtn) historyRestoreBtn.disabled = true;
    setHistoryFeedback('Restoring selected revision...', { target: 'action' });

    const response = await window.api.restoreNoteRevision(currentPath, noteHistorySelectedRevisionId);

    noteHistoryBusy = false;
    if (historyRefreshBtn) historyRefreshBtn.disabled = false;

    if (!response || response.ok !== true) {
      if (historyRestoreBtn) historyRestoreBtn.disabled = false;
      setHistoryFeedback(
        (response && response.error) || 'Failed to restore note revision',
        { target: 'action', kind: 'error' }
      );
      return;
    }

    closeNoteHistoryModal({ preserveState: false });
    const revision = beginStateRevision();
    await loadNotes({
      revision,
      preferredPath: response.currentPath || currentPath,
      focusEditor: true,
      openNoteOptions: {
        forceReload: true,
        skipPendingSave: true
      }
    });
    setAutosaveStatus('Restored revision', { allowConflictOverride: true });
    log(`Restored revision ${response.revisionId} for ${response.currentPath || currentPath}`);
  }

  if (historyRefreshBtn) {
    historyRefreshBtn.addEventListener('click', () => {
      loadNoteHistory({ preserveSelection: true });
    });
  }

  if (historyRestoreBtn) {
    historyRestoreBtn.addEventListener('click', () => {
      restoreSelectedNoteHistoryRevision();
    });
  }

  if (historyCloseBtn) {
    historyCloseBtn.addEventListener('click', () => {
      closeNoteHistoryModal({ preserveState: false });
    });
  }

  if (historyModal) {
    historyModal.addEventListener('click', (event) => {
      if (event.target === historyModal) {
        closeNoteHistoryModal({ preserveState: false });
      }
    });
  }

  function setDeletedNotesFeedback(message, options = {}) {
    const target = options.target === 'action' ? deletedNotesActionFeedbackEl : deletedNotesFeedbackEl;
    if (!target) return;
    target.textContent = String(message || '');
    target.className = 'history-feedback';
    if (options.kind === 'error') {
      target.classList.add('error');
    } else if (options.kind === 'success') {
      target.classList.add('success');
    }
  }

  function clearDeletedNotesFeedback() {
    setDeletedNotesFeedback('');
    setDeletedNotesFeedback('', { target: 'action' });
  }

  function normalizeDeletedNotesResponse(response) {
    if (response && response.ok === true && Array.isArray(response.deletedNotes)) {
      return response;
    }
    return {
      ok: false,
      error: (response && response.error) || 'Failed to load deleted notes'
    };
  }

  function renderDeletedNotePreview(revision) {
    deletedNoteSelectedRevision = revision || null;
    if (!deletedNotesPreviewMetaEl || !deletedNotesPreviewContentEl) return;

    if (!revision) {
      deletedNotesPreviewMetaEl.innerHTML = '';
      deletedNotesPreviewContentEl.textContent = 'Select a deleted note to preview it.';
      return;
    }

    deletedNotesPreviewMetaEl.innerHTML = `
      <div><strong>${escapeHtml(revision.title || deletedNoteSelectedPath || 'Deleted note')}</strong></div>
      <div>Deleted ${escapeHtml(formatRevisionTimestamp(revision.createdAt))} • ${escapeHtml(formatRevisionByteSize(revision.byteSize))}</div>
      <div>${escapeHtml(revision.relPath || deletedNoteSelectedPath || '')}</div>
    `;
    deletedNotesPreviewContentEl.textContent = String(revision.content || '');
  }

  function renderDeletedNotesList() {
    if (!deletedNotesListEl) return;

    if (!deletedNoteItems.length) {
      deletedNotesListEl.innerHTML = '<div class="history-empty">No deleted notes are recoverable.</div>';
      if (deletedNotesRestoreBtn) deletedNotesRestoreBtn.disabled = true;
      renderDeletedNotePreview(null);
      return;
    }

    deletedNotesListEl.innerHTML = '';
    deletedNoteItems.forEach((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `history-entry${item.path === deletedNoteSelectedPath ? ' active' : ''}`;
      button.innerHTML = `
        <div class="history-entry-time">${escapeHtml(item.title || item.path || 'Deleted note')}</div>
        <div class="history-entry-meta">
          <span class="history-entry-badge reason-delete">Deleted ${escapeHtml(formatRevisionTimestamp(item.deletedAt))}</span>
          <span class="history-entry-badge reason-other">${escapeHtml(formatRevisionByteSize(item.byteSize))}</span>
        </div>
        <div class="history-entry-preview">${escapeHtml(item.preview || item.path || 'No preview available')}</div>
      `;
      button.addEventListener('click', async () => {
        await selectDeletedNote(item.path);
      });
      deletedNotesListEl.appendChild(button);
    });

    if (deletedNotesRestoreBtn) {
      deletedNotesRestoreBtn.disabled = !deletedNoteSelectedPath || deletedNotesBusy;
    }
  }

  async function selectDeletedNote(notePath) {
    const item = deletedNoteItems.find(note => note.path === notePath);
    if (!item) return;

    deletedNoteSelectedPath = item.path;
    renderDeletedNotesList();
    renderDeletedNotePreview(null);
    setDeletedNotesFeedback('Loading deleted note preview...');

    const requestId = ++deletedNotesRequestId;
    const response = normalizeHistoryRevisionResponse(
      await window.api.readNoteRevision(item.path, item.revisionId)
    );

    if (requestId !== deletedNotesRequestId || !deletedNotesModal || deletedNotesModal.style.display !== 'block') return;

    if (!response.ok) {
      deletedNoteSelectedRevision = null;
      renderDeletedNotePreview(null);
      setDeletedNotesFeedback(response.error, { kind: 'error' });
      return;
    }

    renderDeletedNotePreview(response.revision);
    clearDeletedNotesFeedback();
  }

  async function loadDeletedNotes(options = {}) {
    if (!deletedNotesModal) return;

    deletedNotesBusy = true;
    if (deletedNotesRefreshBtn) deletedNotesRefreshBtn.disabled = true;
    if (deletedNotesCleanupBtn) deletedNotesCleanupBtn.disabled = true;
    if (deletedNotesRestoreBtn) deletedNotesRestoreBtn.disabled = true;
    setDeletedNotesFeedback('Loading deleted notes...');
    setDeletedNotesFeedback('', { target: 'action' });

    const requestId = ++deletedNotesRequestId;
    const response = normalizeDeletedNotesResponse(await window.api.listDeletedNotes());

    if (requestId !== deletedNotesRequestId || deletedNotesModal.style.display !== 'block') return;

    deletedNotesBusy = false;
    if (deletedNotesRefreshBtn) deletedNotesRefreshBtn.disabled = false;
    if (deletedNotesCleanupBtn) deletedNotesCleanupBtn.disabled = false;

    if (!response.ok) {
      deletedNoteItems = [];
      deletedNoteSelectedPath = null;
      deletedNoteSelectedRevision = null;
      renderDeletedNotesList();
      setDeletedNotesFeedback(response.error, { kind: 'error' });
      return;
    }

    deletedNoteItems = response.deletedNotes || [];
    const preserveSelected =
      options.preserveSelection === true &&
      deletedNoteSelectedPath &&
      deletedNoteItems.some(item => item.path === deletedNoteSelectedPath);
    deletedNoteSelectedPath = preserveSelected
      ? deletedNoteSelectedPath
      : (deletedNoteItems[0] ? deletedNoteItems[0].path : null);
    renderDeletedNotesList();

    if (!deletedNoteSelectedPath) {
      clearDeletedNotesFeedback();
      return;
    }

    await selectDeletedNote(deletedNoteSelectedPath);
  }

  function closeDeletedNotesModal() {
    if (!deletedNotesModal) return;
    deletedNotesModal.style.display = 'none';
    document.removeEventListener('keydown', handleDeletedNotesKeyDown);
    deletedNotesBusy = false;
    deletedNoteItems = [];
    deletedNoteSelectedPath = null;
    deletedNoteSelectedRevision = null;
    renderDeletedNotePreview(null);
    renderDeletedNotesList();
    clearDeletedNotesFeedback();
  }

  async function openDeletedNotesModal() {
    if (!deletedNotesModal) return;
    deletedNotesModal.style.display = 'block';
    document.addEventListener('keydown', handleDeletedNotesKeyDown);
    deletedNoteItems = [];
    deletedNoteSelectedPath = null;
    deletedNoteSelectedRevision = null;
    renderDeletedNotesList();
    renderDeletedNotePreview(null);
    clearDeletedNotesFeedback();
    await loadDeletedNotes();
  }

  function handleDeletedNotesKeyDown(event) {
    if (event.key === 'Escape' && deletedNotesModal && deletedNotesModal.style.display === 'block') {
      closeDeletedNotesModal();
    }
  }

  async function restoreSelectedDeletedNote() {
    const selected = deletedNoteItems.find(item => item.path === deletedNoteSelectedPath);
    if (!selected) return;

    deletedNotesBusy = true;
    if (deletedNotesRefreshBtn) deletedNotesRefreshBtn.disabled = true;
    if (deletedNotesCleanupBtn) deletedNotesCleanupBtn.disabled = true;
    if (deletedNotesRestoreBtn) deletedNotesRestoreBtn.disabled = true;
    setDeletedNotesFeedback('Restoring deleted note...', { target: 'action' });

    const response = await window.api.restoreNoteRevision(selected.path, selected.revisionId);

    deletedNotesBusy = false;
    if (deletedNotesRefreshBtn) deletedNotesRefreshBtn.disabled = false;
    if (deletedNotesCleanupBtn) deletedNotesCleanupBtn.disabled = false;

    if (!response || response.ok !== true) {
      if (deletedNotesRestoreBtn) deletedNotesRestoreBtn.disabled = false;
      setDeletedNotesFeedback(
        (response && response.error) || 'Failed to restore deleted note',
        { target: 'action', kind: 'error' }
      );
      return;
    }

    closeDeletedNotesModal();
    const revision = beginStateRevision();
    await loadNotes({
      revision,
      preferredPath: response.currentPath || selected.path,
      focusEditor: true,
      openNoteOptions: {
        forceReload: true,
        skipPendingSave: true
      }
    });
    setAutosaveStatus('Restored deleted note', { allowConflictOverride: true });
    log(`Restored deleted note ${response.currentPath || selected.path}`);
  }

  async function cleanupDeletedNotesFromModal() {
    if (!deletedNotesModal) return;
    deletedNotesBusy = true;
    if (deletedNotesRefreshBtn) deletedNotesRefreshBtn.disabled = true;
    if (deletedNotesCleanupBtn) deletedNotesCleanupBtn.disabled = true;
    if (deletedNotesRestoreBtn) deletedNotesRestoreBtn.disabled = true;
    setDeletedNotesFeedback('Cleaning up deleted notes older than 30 days...', { target: 'action' });

    const response = await window.api.cleanupDeletedNotes();

    deletedNotesBusy = false;
    if (deletedNotesRefreshBtn) deletedNotesRefreshBtn.disabled = false;
    if (deletedNotesCleanupBtn) deletedNotesCleanupBtn.disabled = false;

    if (!response || response.ok !== true) {
      setDeletedNotesFeedback(
        (response && response.error) || 'Failed to clean up deleted notes',
        { target: 'action', kind: 'error' }
      );
      renderDeletedNotesList();
      return;
    }

    await loadDeletedNotes({ preserveSelection: true });
    setDeletedNotesFeedback(`Removed ${response.removedCount || 0} old deleted note${response.removedCount === 1 ? '' : 's'}.`, {
      target: 'action',
      kind: 'success'
    });
  }

  if (deletedNotesRefreshBtn) {
    deletedNotesRefreshBtn.addEventListener('click', () => {
      loadDeletedNotes({ preserveSelection: true });
    });
  }

  if (deletedNotesCleanupBtn) {
    deletedNotesCleanupBtn.addEventListener('click', () => {
      cleanupDeletedNotesFromModal();
    });
  }

  if (deletedNotesRestoreBtn) {
    deletedNotesRestoreBtn.addEventListener('click', () => {
      restoreSelectedDeletedNote();
    });
  }

  if (deletedNotesCloseBtn) {
    deletedNotesCloseBtn.addEventListener('click', () => {
      closeDeletedNotesModal();
    });
  }

  if (deletedNotesModal) {
    deletedNotesModal.addEventListener('click', (event) => {
      if (event.target === deletedNotesModal) {
        closeDeletedNotesModal();
      }
    });
  }

  function formatFreshnessSummary(freshness) {
    if (!freshness || typeof freshness !== 'object') return 'No freshness data';

    const parts = [];
    const editedAt = freshness.editedAt || freshness.editedAtIso || null;
    const capturedAt = freshness.capturedAt || null;
    const captureLabel = freshness.captureLabel || 'Captured';
    const modifiedAt = Number(freshness.mtimeMs);
    const byteSize = Number(freshness.size);
    if (editedAt) {
      parts.push(`Edited ${formatRevisionTimestamp(editedAt)}`);
    } else if (capturedAt) {
      parts.push(`${captureLabel} ${formatRevisionTimestamp(capturedAt)}`);
    } else if (Number.isFinite(modifiedAt) && modifiedAt > 0) {
      parts.push(`Modified ${formatRevisionTimestamp(new Date(modifiedAt).toISOString())}`);
    }
    if (Number.isFinite(byteSize) && byteSize >= 0) {
      parts.push(formatRevisionByteSize(byteSize));
    }
    return parts.join(' • ') || 'No freshness data';
  }

  function setConflictFeedback(message, options = {}) {
    const target = options.target === 'action' ? conflictActionFeedbackEl : conflictFeedbackEl;
    if (!target) return;
    target.textContent = String(message || '');
    target.className = 'conflict-feedback';
    if (options.kind === 'error') {
      target.classList.add('error');
    } else if (options.kind === 'success') {
      target.classList.add('success');
    }
  }

  function clearConflictFeedback() {
    setConflictFeedback('');
    setConflictFeedback('', { target: 'action' });
  }

  function setConflictRecoveryBusy(isBusy, message = '') {
    conflictRecoveryBusy = isBusy;
    if (conflictContinueBtn) conflictContinueBtn.disabled = isBusy;
    if (conflictOpenHistoryBtn) conflictOpenHistoryBtn.disabled = isBusy;
    if (conflictKeepMineBtn) conflictKeepMineBtn.disabled = isBusy;
    if (conflictReloadDiskBtn) conflictReloadDiskBtn.disabled = isBusy;
    if (message) {
      setConflictFeedback(message, { target: 'action' });
    } else if (!isBusy) {
      setConflictFeedback('', { target: 'action' });
    }
  }

  function renderConflictPanel(metaEl, contentEl, snapshot, emptyMessage) {
    if (!metaEl || !contentEl) return;

    if (!snapshot) {
      metaEl.textContent = emptyMessage || 'Unavailable';
      contentEl.textContent = emptyMessage || 'Unavailable';
      contentEl.classList.add('empty');
      return;
    }

    const title = snapshot.title ? String(snapshot.title) : 'Untitled';
    metaEl.textContent = `${title} • ${formatFreshnessSummary(snapshot.freshness)}`;
    contentEl.textContent = String(snapshot.content || '');
    contentEl.classList.toggle('empty', String(snapshot.content || '').length === 0);
    if (!String(snapshot.content || '').length) {
      contentEl.textContent = '(Empty)';
    }
  }

  function renderConflictRecoveryContext(context) {
    conflictRecoveryContext = context || null;
    if (!context) return;

    if (conflictModalTitleEl) {
      conflictModalTitleEl.textContent = context.source === 'save-conflict' ? 'Save Conflict' : 'Changed On Disk';
    }
    if (conflictModalSubtitleEl) {
      conflictModalSubtitleEl.textContent = `${context.title || noteTitleEl.textContent || 'Current note'} • ${context.path || currentPath || ''}`;
    }
    if (conflictSummaryEl) {
      conflictSummaryEl.textContent = context.summary || '';
    }

    renderConflictPanel(conflictEditorMetaEl, conflictEditorContentEl, context.editorNote, 'No editor content available');
    renderConflictPanel(conflictDiskMetaEl, conflictDiskContentEl, context.diskNote, 'No disk version available');
    renderConflictPanel(conflictBaseMetaEl, conflictBaseContentEl, context.baseNote, 'Base version not available');
    clearConflictFeedback();
  }

  async function buildConflictRecoveryContext(options = {}) {
    const source = options.source || (saveConflictState ? 'save-conflict' : 'external-change');
    const pathForContext = currentPath || (options.conflictResult && options.conflictResult.currentPath) || null;
    const titleForContext = noteTitleEl.textContent || pathForContext || 'Current note';
    const editorContent = editorEl.value;
    const editorNote = {
      title: `${titleForContext} (editor)`,
      content: editorContent,
      freshness: dirty
        ? {
            editedAt: currentEditorEditedAt || new Date().toISOString(),
            size: getByteSizeForText(editorContent)
          }
        : (currentNoteFreshness
          ? {
              ...currentNoteFreshness,
              size: getByteSizeForText(editorContent)
            }
          : {
              size: getByteSizeForText(editorContent)
            })
    };
    const baseNote = currentNoteBaseSnapshot
      ? {
          title: `${currentNoteBaseSnapshot.title || titleForContext} (base)`,
          content: currentNoteBaseSnapshot.content,
          freshness: {
            ...(currentNoteBaseSnapshot.freshness || {}),
            capturedAt: currentNoteBaseSnapshot.capturedAt || null,
            captureLabel: 'Captured',
            size: getByteSizeForText(currentNoteBaseSnapshot.content)
          }
        }
      : null;

    let diskNote = null;
    const conflictResult = options.conflictResult || saveConflictState;
    if (conflictResult && conflictResult.diskNote) {
      diskNote = {
        title: (conflictResult.diskNote.metadata && conflictResult.diskNote.metadata.title) || titleForContext,
        content: conflictResult.diskNote.content || '',
        freshness: conflictResult.diskNote.freshness || conflictResult.actualFreshness || null
      };
    } else if (pathForContext) {
      const latestNote = await window.api.readNote(pathForContext);
      diskNote = {
        title: (latestNote.metadata && latestNote.metadata.title) || titleForContext,
        content: latestNote.content || '',
        freshness: latestNote.freshness || null
      };
    }

    return {
      source,
      path: pathForContext,
      title: titleForContext,
      summary: source === 'save-conflict'
        ? 'Your save was blocked because a newer disk version exists. Nothing was overwritten. Use one of the recovery actions below to preserve your edits or reload the file.'
        : 'This note changed on disk while you still had unsaved edits. Review the versions before deciding whether to keep your local work, reload disk, or inspect history.',
      editorNote,
      diskNote,
      baseNote
    };
  }

  function closeConflictRecoveryModal(options = {}) {
    if (!conflictModal) return;
    conflictModal.style.display = 'none';
    window.__conflictModalOpen = false;
    conflictRecoveryBusy = false;
    if (options.preserveState === false) {
      conflictRecoveryContext = null;
      if (conflictModalTitleEl) conflictModalTitleEl.textContent = 'Recovery Needed';
      if (conflictModalSubtitleEl) conflictModalSubtitleEl.textContent = '';
      if (conflictSummaryEl) conflictSummaryEl.textContent = '';
      renderConflictPanel(conflictEditorMetaEl, conflictEditorContentEl, null, 'No editor content available');
      renderConflictPanel(conflictDiskMetaEl, conflictDiskContentEl, null, 'No disk version available');
      renderConflictPanel(conflictBaseMetaEl, conflictBaseContentEl, null, 'Base version not available');
    }
    clearConflictFeedback();
  }

  async function openConflictRecoveryModal(options = {}) {
    if (!currentPath || !conflictModal) return;

    conflictModal.style.display = 'block';
    window.__conflictModalOpen = true;
    setConflictRecoveryBusy(true, 'Loading recovery details...');
    if (conflictModalTitleEl) {
      conflictModalTitleEl.textContent = options.source === 'save-conflict' ? 'Save Conflict' : 'Changed On Disk';
    }
    if (conflictModalSubtitleEl) {
      conflictModalSubtitleEl.textContent = `${noteTitleEl.textContent || 'Current note'} • ${currentPath}`;
    }
    if (conflictSummaryEl) {
      conflictSummaryEl.textContent = 'Loading the latest disk version...';
    }

    const requestId = ++conflictRecoveryRequestId;
    try {
      const context = await buildConflictRecoveryContext(options);
      if (requestId !== conflictRecoveryRequestId || !window.__conflictModalOpen) return;
      renderConflictRecoveryContext(context);
      setConflictRecoveryBusy(false);
    } catch (error) {
      if (requestId !== conflictRecoveryRequestId || !window.__conflictModalOpen) return;
      setConflictRecoveryBusy(false);
      setConflictFeedback(error.message || 'Failed to load recovery details', { kind: 'error' });
    }
  }

  function continueConflictRecoveryEditing() {
    closeConflictRecoveryModal({ preserveState: false });
    if (!editorEl.disabled) {
      requestAnimationFrame(() => {
        editorEl.focus({ preventScroll: true });
      });
    }
  }

  async function reloadDiskVersionFromConflict() {
    if (!currentPath) return;
    setConflictRecoveryBusy(true, 'Reloading latest disk version...');
    const targetPath = currentPath;
    closeConflictRecoveryModal({ preserveState: false });
    await openNote(targetPath, {
      forceReload: true,
      skipPendingSave: true,
      focusEditor: true
    });
    setAutosaveStatus('Reloaded disk version', { allowConflictOverride: true });
  }

  async function keepMineAsRecoveredNote() {
    if (!currentPath) return;
    setConflictRecoveryBusy(true, 'Creating recovery note...');
    try {
      const baseTitle = noteTitleEl.textContent || 'Recovered note';
      const recoveryContent = editorEl.value;
      const created = await window.api.createNote(`${baseTitle} (Recovered)`, recoveryContent);
      const createdPath = created.currentPath || created.path;
      if (created.linkStats) {
        applyAuthoritativeLinkState(created.linkStats, { currentPath: createdPath, clearBacklinks: !currentPath });
      }
      closeConflictRecoveryModal({ preserveState: false });
      const revision = beginStateRevision();
      await nextPaint();
      await openNote(createdPath, {
        revision,
        forceReload: true,
        skipPendingSave: true,
        focusEditor: true
      });
      setAutosaveStatus('Recovered to new note', { allowConflictOverride: true });
      void loadNotes({
        revision,
        resetSidebarScroll: false
      });
    } catch (error) {
      setConflictRecoveryBusy(false);
      setConflictFeedback(error.message || 'Failed to create recovery note', {
        target: 'action',
        kind: 'error'
      });
    }
  }

  async function openHistoryFromConflict() {
    closeConflictRecoveryModal({ preserveState: false });
    await openNoteHistoryModal();
  }

  if (conflictContinueBtn) {
    conflictContinueBtn.addEventListener('click', () => {
      continueConflictRecoveryEditing();
    });
  }

  if (conflictReloadDiskBtn) {
    conflictReloadDiskBtn.addEventListener('click', () => {
      reloadDiskVersionFromConflict();
    });
  }

  if (conflictKeepMineBtn) {
    conflictKeepMineBtn.addEventListener('click', () => {
      keepMineAsRecoveredNote();
    });
  }

  if (conflictOpenHistoryBtn) {
    conflictOpenHistoryBtn.addEventListener('click', () => {
      openHistoryFromConflict();
    });
  }

  if (conflictModal) {
    conflictModal.addEventListener('click', (event) => {
      if (event.target === conflictModal) {
        continueConflictRecoveryEditing();
      }
    });
  }

  async function toggleTaskListItem(taskIndex, checked, checkbox) {
    if (taskIndex < 0) return false;

    if (currentVirtualNote && currentVirtualNote.type === 'incomplete-tasks') {
      const taskRef = currentVirtualNote.taskRefs && currentVirtualNote.taskRefs[taskIndex];
      if (!taskRef || !window.api || !window.api.toggleTask) return false;
      try {
        if (checkbox) checkbox.disabled = true;
        const result = await window.api.toggleTask(taskRef.sourcePath, taskRef.line, checked);
        if (result && result.linkStats) {
          applyAuthoritativeLinkState(result.linkStats, { currentPath: result.currentPath ?? currentPath });
        }
        if (result && result.note) {
          currentVirtualNote = result.note.virtual || null;
          editorEl.value = result.note.content || '';
          noteTitleEl.textContent = (result.note.metadata && result.note.metadata.title) || noteTitleEl.textContent;
          await renderPreview();
        } else {
          await openNote(currentPath);
        }
        await loadNotes({ refreshOpenNote: false });
        setAutosaveStatus('Saved');
        return true;
      } catch (e) {
        log('toggle task error: ' + e.message);
        setAutosaveStatus('Task update failed', { allowConflictOverride: true });
        return false;
      } finally {
        if (checkbox) checkbox.disabled = false;
      }
    }

    if (editorEl.disabled) return false;

    const taskPattern = /^(\s*(?:[-*+]|\d+\.)\s+\[)( |x|X)(\]\s+)/gm;
    const matches = Array.from(editorEl.value.matchAll(taskPattern));
    const target = matches[taskIndex];
    if (!target || target.index == null) return false;

    const markerIndex = target.index + target[1].length;
    const nextMarker = checked ? 'x' : ' ';
    editorEl.value =
      editorEl.value.slice(0, markerIndex) +
      nextMarker +
      editorEl.value.slice(markerIndex + 1);

    editorEl.selectionStart = editorEl.selectionEnd = markerIndex + 1;
    beginStateRevision();
    updateGlobalDirty(true);
    saveBtn.disabled = false;
    setAutosaveStatus('Editing...', { allowConflictOverride: true });
    renderPreview();
    scheduleAutosave();
    return true;
  }

  function enhanceTaskLists(rootEl = previewEl){
    let taskIndex = 0;
    rootEl.querySelectorAll('li').forEach(li => {
      if (li.closest('pre, code')) return;

      const existingCheckbox = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
      if (existingCheckbox) {
        existingCheckbox.disabled = false;
        existingCheckbox.dataset.taskIndex = String(taskIndex);
        existingCheckbox.style.cursor = 'pointer';
        existingCheckbox.addEventListener('change', async () => {
          const currentIndex = Number(existingCheckbox.dataset.taskIndex);
          const updated = await toggleTaskListItem(currentIndex, existingCheckbox.checked, existingCheckbox);
          if (!updated) {
            existingCheckbox.checked = !existingCheckbox.checked;
          }
        });
        taskIndex += 1;
        return;
      }

      const markerHost = li.firstElementChild && li.firstElementChild.tagName === 'P'
        ? li.firstElementChild
        : li;
      const firstTextNode = Array.from(markerHost.childNodes).find(node =>
        node.nodeType === Node.TEXT_NODE && node.nodeValue && node.nodeValue.trim().length > 0
      );

      if (!firstTextNode) return;

      const match = firstTextNode.nodeValue.match(/^(\s*)\[( |x|X)\]\s+/);
      if (!match) return;

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = match[2].toLowerCase() === 'x';
      checkbox.dataset.taskIndex = String(taskIndex);
      checkbox.style.marginRight = '6px';
      checkbox.style.verticalAlign = 'middle';
      checkbox.style.cursor = 'pointer';
      checkbox.addEventListener('change', async () => {
        const currentIndex = Number(checkbox.dataset.taskIndex);
        const updated = await toggleTaskListItem(currentIndex, checkbox.checked, checkbox);
        if (!updated) {
          checkbox.checked = !checkbox.checked;
        }
      });

      firstTextNode.nodeValue = firstTextNode.nodeValue.slice(match[0].length);
      markerHost.insertBefore(checkbox, firstTextNode);
      li.style.listStyle = 'none';
      li.style.marginLeft = '-1.2em';
      taskIndex += 1;
    });
  }

  function enhancePreviewLinks(rootEl = previewEl){
    // Convert [[slug]] patterns in rendered HTML (still plain text) into anchor tags
    // Simple regex pass: find [[...]] and wrap
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null);
    const toTransform = [];
    while(walker.nextNode()){
      const node = walker.currentNode;
      if(node.parentElement?.closest('pre, code')) continue;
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
    rootEl.querySelectorAll('a').forEach(a => {
      a.addEventListener('click', async (e) => {
        const slug = a.dataset.internalSlug;
  if(slug){
          e.preventDefault();
          // Check if note exists
          const sourcePath = currentPath;
          const match = allNotesCache.includes(slug);
          if(!match){ 
            if (pendingMissingLinkCreations.has(slug)) {
              return;
            }

            // Note doesn't exist - offer to create it
            log(`Creating missing note: ${slug}`);
            pendingMissingLinkCreations.add(slug);
            try {
              // Save current note first if dirty
              if(dirty && currentPath) {
                const saved = await saveCurrentEditorState('Saved before creating missing note');
                if (!saved) return;
              }
              
              // Create the new note
              const created = window.api.createNoteWithSlug
                ? await window.api.createNoteWithSlug(slug, slug)
                : await window.api.createNote(slug);
              const createdPath = created.currentPath || created.path;
              const revision = beginStateRevision();
              markNoteViewed(createdPath);
              
              // Update linkStats from backend
              if(created.linkStats) {
                applyAuthoritativeLinkState(created.linkStats, { clearBacklinks: !currentPath });
                log(`Created note: linkStats updated from backend`);
              }
              
              // Reload notes list to include the new note
              await loadNotes({
                revision,
                preferredPath: createdPath,
                focusEditor: true,
                openNoteOptions: {
                  navigationSourcePath: sourcePath
                }
              });
              
            } catch(err) {
              log('Error creating note: ' + err.message);
            } finally {
              pendingMissingLinkCreations.delete(slug);
            }
            return; 
          }
          await openNote(slugToPath[slug], { navigationSourcePath: sourcePath });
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
        } else if(isRelativeMarkdownFileLink(href)){
          e.preventDefault();
          if (!window.api?.openLinkedFile) {
            log(`Cannot open linked file: ${href}`);
            return;
          }

          try {
            const result = await window.api.openLinkedFile(href);
            if (!result?.ok) {
              log(`Linked file not opened (${result?.error || 'unknown'}): ${href}`);
            }
          } catch (err) {
            log(`Error opening linked file: ${err.message}`);
          }
        }
      });
    });
  }

  async function fixAttachmentImages(rootEl = previewEl){
    // Load images from the collection's attachments and block every other address
    trace('fixAttachmentImages: Starting image fix process');
    let images = rootEl.querySelectorAll('img');
    trace(`Images found in preview: ${images.length}`);

    // Fallback: if no <img> tags but raw markdown image syntax exists, convert manually
    if (images.length === 0) {
      const rawMarkdownPattern = /!\[[^\]]*\]\([^\)]+\)/;
      if (rawMarkdownPattern.test(rootEl.textContent)) {
        trace('Raw image markdown detected in preview text. Applying fallback conversion.');
        // Walk text nodes and replace patterns with img elements
        const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null);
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
                img.dataset.noteSrc = src;
                img.style.maxWidth = '100%';
                img.style.height = 'auto';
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
        images = rootEl.querySelectorAll('img');
      }
    }

    if (images.length === 0) return; // still nothing to do

    try {
      for (const img of images) {
        const src = img.dataset.noteSrc;
        if (src === undefined) continue; // Embedded data, already loaded.

        if (replaceNonImageAttachmentImage(img)) {
          continue;
        }

        const resolved = await window.api.resolveAttachmentMedia(src);
        if (resolved?.ok && resolved.url) {
          img.setAttribute('src', resolved.url);
        } else {
          const blocked = document.createElement('span');
          blocked.className = 'blocked-local-media';
          const remote = /^https?:/i.test(src);
          blocked.textContent = `[Blocked ${remote ? 'remote' : 'local'} image: ${img.alt || src}]`;
          blocked.title = remote
            ? 'Notes show only images stored in the collection attachments'
            : resolved?.error || 'Local image is outside collection attachments';
          img.replaceWith(blocked);
        }
      }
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
    const rect = editorEl.coordsAtPos(cursor) || editorEl.getBoundingClientRect();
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
    linkSuggestEl.style.display='block';
    linkSuggestEl.style.visibility='hidden';
    positionSuggest(rect);
    linkSuggestEl.style.visibility='visible';
  }

  function highlightItem(i){
    [...linkSuggestEl.children].forEach((c,idx)=>{
      c.style.background = idx===i ? '#e6f0ff' : 'transparent';
    });
    linkSuggestEl.dataset.activeIndex = i;
  }

  function positionSuggest(caret){
    const editorRect = editorEl.getBoundingClientRect();
    if (!linkSuggestEl.dataset.defaultMaxHeight) {
      const computedMaxHeight = parseFloat(window.getComputedStyle(linkSuggestEl).maxHeight);
      linkSuggestEl.dataset.defaultMaxHeight = Number.isFinite(computedMaxHeight) ? String(computedMaxHeight) : '200';
    }

    const defaultMaxHeight = Number(linkSuggestEl.dataset.defaultMaxHeight) || 200;
    linkSuggestEl.style.maxHeight = defaultMaxHeight + 'px';

    const placement = resolveLinkSuggestPlacement(
      {
        top: caret.top != null ? caret.top : editorRect.top,
        bottom: caret.bottom != null ? caret.bottom : editorRect.top + 18,
        left: caret.left != null ? caret.left : editorRect.left + 10
      },
      linkSuggestEl.getBoundingClientRect(),
      {
        width: window.innerWidth,
        height: window.innerHeight
      },
      {
        gap: 2,
        margin: 8,
        defaultMaxHeight
      }
    );

    linkSuggestEl.style.top = placement.top + 'px';
    linkSuggestEl.style.left = placement.left + 'px';
    linkSuggestEl.style.maxHeight = placement.maxHeight + 'px';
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
    beginStateRevision();
    updateGlobalDirty(true); saveBtn.disabled=false; scheduleAutosave();
  }

  function closeLinkSuggest(){
    linkSuggestActive=false; linkTriggerPos=-1; linkQuery='';
    if(linkSuggestEl){ linkSuggestEl.style.display='none'; linkSuggestEl.innerHTML=''; }
  }

  function focusEditorFromPointerEvent(event) {
    if (!editorEl || editorEl.disabled) return;
    if (event.button != null && event.button !== 0) return;

    const target = event.target;
    if (linkSuggestEl && linkSuggestEl.contains(target)) return;
    if (editorCtxMenu && editorCtxMenu.contains(target)) return;

    // Force focus back into the textarea when the editor surface is clicked.
    if (!isEditorFocused()) {
      editorEl.focus({ preventScroll: true });
    }
  }

  if (editorPaneEl) {
    editorPaneEl.addEventListener('pointerdown', focusEditorFromPointerEvent);
    editorPaneEl.addEventListener('keydown', captureEditorSelectionSyncModeFromKeydown, true);
  }

  editorEl.addEventListener('click', focusEditorFromPointerEvent);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (commandPaletteModal && commandPaletteModal.style.display === 'block') {
        e.preventDefault();
        e.stopPropagation();
        closeCommandPaletteModal();
        return;
      }
      if (conflictModal && conflictModal.style.display === 'block') {
        e.preventDefault();
        e.stopPropagation();
        continueConflictRecoveryEditing();
        return;
      }
      if (historyModal && historyModal.style.display === 'block') {
        e.preventDefault();
        e.stopPropagation();
        closeNoteHistoryModal({ preserveState: false });
        return;
      }
      if (markdownReferenceModal && markdownReferenceModal.style.display === 'block') {
        e.preventDefault();
        e.stopPropagation();
        closeMarkdownReferenceModal();
        return;
      }
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    const lowerKey = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    const code = typeof e.code === 'string' ? e.code : '';
    if (lowerKey === 'k') {
      e.preventDefault();
      e.stopPropagation();
      openGlobalSearchModal();
      return;
    }
    if (lowerKey === 'p') {
      e.preventDefault();
      e.stopPropagation();
      openCommandPaletteModal();
      return;
    }
    if (lowerKey === 's' || code === 'KeyS') {
      e.preventDefault();
      e.stopPropagation();
      if (secondaryWorkspace.isFocused()) void secondaryWorkspace.flush();
      else saveBtn.click();
      return;
    }
    if (lowerKey === 'n' || code === 'KeyN') {
      e.preventDefault();
      e.stopPropagation();
      showNewNoteModal();
      return;
    }
    if (lowerKey === 'f' || code === 'KeyF') {
      if (isCommandSurfaceOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      openFindBar('find');
      return;
    }
    if (lowerKey === 'h' || code === 'KeyH') {
      if (isCommandSurfaceOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        openNoteHistoryModal();
        return;
      }
      openFindBar('replace');
    }
  }, true);

  editorEl.addEventListener('scroll', () => {
    if (scrollSyncState.suppressEditor) return;
    if (pendingExplicitPreviewScrollPlan) {
      recordScrollDecision('editor-scroll-skipped', {
        reason: 'pending-explicit-preview-plan'
      });
      updateScrollDiagnostics('editor-scroll-explicit-plan');
      logScrollState('editor-scroll-explicit-plan');
      return;
    }
    if (suppressNextEditorScrollSyncCount > 0) {
      recordScrollDecision('editor-scroll-skipped', {
        reason: 'suppress-next-editor-scroll-sync'
      });
      suppressNextEditorScrollSyncCount -= 1;
      updateScrollDiagnostics('editor-scroll-caret-sync');
      logScrollState('editor-scroll-caret-sync');
      return;
    }
    if (getPendingEditorSelectionSyncMode() === 'caret' && isEditorFocused()) {
      recordScrollDecision('editor-scroll-skipped', {
        reason: 'active-caret-navigation'
      });
      updateScrollDiagnostics('editor-scroll-caret-navigation');
      logScrollState('editor-scroll-caret-navigation');
      return;
    }
    queueScrollSync(editorEl, previewEl, 'suppressPreview');
    updateScrollDiagnostics('editor-scroll');
    logScrollState('editor-scroll');
  });

  previewEl.addEventListener('scroll', () => {
    if (scrollSyncState.suppressPreview) return;
    if (isEditorFocused()) {
      recordScrollDecision('preview-scroll-skipped', {
        reason: 'editor-focused'
      });
      return;
    }
    queueScrollSync(previewEl, editorEl, 'suppressEditor');
    updateScrollDiagnostics('preview-scroll');
    logScrollState('preview-scroll');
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
    const divRect = div.getBoundingClientRect();
    const result = {
      // Visible caret position within the textarea viewport.
      top: rect.top - divRect.top - textarea.scrollTop,
      left: rect.left - divRect.left - textarea.scrollLeft
    };
    document.body.removeChild(div);
    return result;
  }

  // computeBacklinks removed (link graph persisted in main process)

  // escapeRegex no longer needed after refactor
});
// End of file
