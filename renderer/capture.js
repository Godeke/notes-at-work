const content = document.getElementById('content');
const target = document.getElementById('target');
const status = document.getElementById('status');
const save = document.getElementById('save');
const cancel = document.getElementById('cancel');
let draftKey = null;
let busy = false;

function persistDraft() {
  if (!draftKey) return;
  try { localStorage.setItem(draftKey, JSON.stringify({ content: content.value, target: target.value })); }
  catch (error) { status.textContent = 'Draft could not be stored locally. Keep this window open until saved.'; }
}

async function initialize() {
  try {
    const context = await window.captureApi.getContext();
    draftKey = `notesAtWork.captureDraft:${context.collection}`;
    document.getElementById('collection').textContent = context.collection;
    document.getElementById('shortcut').textContent = context.shortcutRegistered
      ? `${context.shortcut} opens capture. Ctrl+Enter saves; Escape keeps the draft and returns.`
      : 'Global shortcut unavailable. Use Quick Capture in Ctrl+P. Ctrl+Enter saves; Escape keeps the draft and returns.';
    target.replaceChildren(new Option('Inbox', ''));
    for (const note of context.notes) target.add(new Option(`Append to ${note.title}`, note.path));
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch (error) { status.textContent = 'Stored draft could not be read.'; }
    content.value = draft && typeof draft.content === 'string' ? draft.content : '';
    target.value = draft && typeof draft.target === 'string' ? draft.target : '';
    if (target.selectedIndex < 0) {
      target.add(new Option('Unavailable destination — choose another note', draft.target));
      target.value = draft.target;
      status.textContent = 'The draft destination is unavailable. Choose another note before saving.';
    }
    content.focus();
  } catch (error) { status.textContent = error.message; }
}

content.addEventListener('input', persistDraft);
target.addEventListener('change', persistDraft);
save.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  save.disabled = true;
  cancel.disabled = true;
  content.disabled = true;
  target.disabled = true;
  persistDraft();
  let saved = false;
  try {
    await window.captureApi.save(content.value, target.value);
    saved = true;
    content.value = '';
    localStorage.removeItem(draftKey);
    status.textContent = '';
  } catch (error) { status.textContent = error.message; }
  finally {
    busy = false;
    save.disabled = false;
    cancel.disabled = false;
    content.disabled = false;
    target.disabled = false;
    if (!saved) content.focus();
  }
});
cancel.addEventListener('click', async () => {
  if (busy) return;
  persistDraft();
  try { await window.captureApi.cancel(); } catch (error) { status.textContent = error.message; }
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); save.click(); }
  if (event.key === 'Escape') { event.preventDefault(); cancel.click(); }
});
window.captureApi.onOpen(() => { status.textContent = ''; void initialize(); });
void initialize();
