# Ask OpenAI

Open a note and click **Ask OpenAI** in the toolbar, or use the command palette (Ctrl+P). Select text in the Markdown editor first to send an excerpt; otherwise the whole note body is selected. The dialog previews the exact text to send, including unsaved edits. Attachments and linked notes are not uploaded.

Expand **API key setup** and save an OpenAI API key, or set `OPENAI_API_KEY` before launching the app. Saved keys use Electron safeStorage encryption in the application's user data directory, outside collections; they are never returned to the renderer. Removing a saved key falls back to the environment variable if set. Secure storage must be available to save a key.

Enter an API model name available to your project and a prompt, then click **Send to OpenAI**. The last successfully used model is remembered. Requests use the Responses API with `store: false`, a two-minute timeout, and an 8,192 output-token limit. API usage is billed to the key's project; available credits and model access are managed in your OpenAI account. This feature does not sign in through Codex.

Review the plain-text response, then **Insert after source**, **Copy response**, or **Close**. Insertion adds the response after the original selection or at the end of the whole note, using normal undo and autosave. If the note or collection has changed, insertion is blocked; the response can still be copied. Closing while waiting cancels the local request, but cannot guarantee that OpenAI has not already processed or billed it. Requests are not automatically retried.

Only clicking Send transmits the preview and prompt. Disabling response storage is not a guarantee of zero provider retention. See [OpenAI's data controls](https://developers.openai.com/api/docs/guides/your-data).
