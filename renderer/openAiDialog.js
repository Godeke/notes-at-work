export function openAiDialog({ api, snapshot, insert }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'openAiDialog';
  dialog.setAttribute('aria-label', 'Ask OpenAI');
  dialog.style.cssText = 'width:min(760px,85vw);max-height:85vh;overflow:auto;padding:24px;';
  dialog.innerHTML = `
    <h2>Ask OpenAI</h2>
    <p>Send the text below and your prompt to OpenAI. API usage is billed to the project associated with your API key.</p>
    <details><summary>API key setup</summary>
      <p>Saved keys are encrypted on this computer. You can also set OPENAI_API_KEY before starting Notes at Work.</p>
      <label>API key <input id="aiKey" type="password" autocomplete="off" spellcheck="false"></label>
      <button id="aiSaveKey" type="button">Save key</button>
      <button id="aiRemoveKey" type="button">Remove saved key</button>
    </details>
    <p id="aiKeyStatus"></p>
    <label>Model <input id="aiModel" placeholder="Enter an API model name" spellcheck="false"></label>
    <p><label>Send <select id="aiScope"><option value="selection">Selected text</option><option value="note">Whole note</option></select></label></p>
    <label>Text to send<textarea id="aiSource" readonly rows="5"></textarea></label>
    <label>Prompt<textarea id="aiPrompt" rows="3" placeholder="For example: Summarize this in three bullet points." maxlength="20000"></textarea></label>
    <button id="aiSend" type="button">Send to OpenAI</button>
    <p id="aiStatus" role="status" aria-live="polite"></p>
    <label>Response<textarea id="aiResponse" readonly rows="8"></textarea></label>
    <p><button id="aiInsert" type="button" disabled>Insert after source</button>
    <button id="aiCopy" type="button" disabled>Copy response</button>
    <button id="aiClose" type="button">Close</button></p>`;
  const el = id => dialog.querySelector(`#ai${id}`);
  dialog.querySelectorAll('textarea').forEach(node => { node.style.cssText = 'display:block;box-sizing:border-box;width:100%;margin:6px 0 14px;'; });
  let busy = false;
  let sourceEnd = snapshot.end;
  const hasSelection = snapshot.start !== snapshot.end;
  el('Scope').options[0].disabled = !hasSelection;
  el('Scope').value = hasSelection ? 'selection' : 'note';
  const updateSource = () => {
    el('Source').value = el('Scope').value === 'selection' ? snapshot.text.slice(snapshot.start, snapshot.end) : snapshot.text;
  };
  updateSource();
  el('Scope').addEventListener('change', updateSource);
  try { el('Model').value = localStorage.getItem('openai-model') || ''; } catch (_) {}
  const status = message => { el('Status').textContent = message; };
  const keyStatus = result => {
    el('KeyStatus').textContent = result.error || (result.configured ? 'API key configured.' : 'Add an API key to get started.');
    if (!result.configured) dialog.querySelector('details').open = true;
  };
  api.openAiStatus().then(keyStatus).catch(error => status(error.message));
  for (const [id, action] of [['SaveKey', () => api.openAiSaveKey(el('Key').value)], ['RemoveKey', () => api.openAiRemoveKey()]]) {
    el(id).addEventListener('click', async () => {
      try { keyStatus(await action()); el('Key').value = ''; }
      catch (error) { status(error.message); }
    });
  }
  el('Send').addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    sourceEnd = el('Scope').value === 'selection' ? snapshot.end : snapshot.text.length;
    for (const id of ['Send', 'Scope', 'Model', 'Prompt', 'SaveKey', 'RemoveKey']) el(id).disabled = true;
    el('Insert').disabled = el('Copy').disabled = true;
    el('Response').value = '';
    el('Close').textContent = 'Cancel and close';
    status('Waiting for OpenAI…');
    try {
      const model = el('Model').value.trim();
      const result = await api.openAiGenerate({ model, prompt: el('Prompt').value, text: el('Source').value });
      if (!dialog.isConnected) return;
      try { localStorage.setItem('openai-model', model); } catch (_) {}
      el('Response').value = result.text;
      el('Insert').disabled = el('Copy').disabled = false;
      status('Review the response, then insert it or close without changing the note.');
    } catch (error) { status(error.message); }
    finally {
      busy = false;
      for (const id of ['Send', 'Scope', 'Model', 'Prompt', 'SaveKey', 'RemoveKey']) el(id).disabled = false;
      el('Close').textContent = 'Close';
    }
  });
  el('Insert').addEventListener('click', () => {
    try { insert(snapshot, sourceEnd, el('Response').value); dialog.close(); }
    catch (error) { status(error.message); }
  });
  el('Copy').addEventListener('click', async () => {
    try { await api.copyText(el('Response').value); status('Response copied.'); }
    catch (error) { status(error.message); }
  });
  el('Close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('close', () => {
    if (busy) api.openAiCancel().catch(() => {});
    el('Key').value = '';
    dialog.remove();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  el('Prompt').focus();
}
