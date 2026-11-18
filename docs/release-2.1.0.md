# Notes at Work 2.1.0

This feature release adds Ask OpenAI to the note toolbar and command palette.

- Send selected Markdown text or the whole current note with a custom prompt.
- Preview the exact source before sending, including unsaved edits.
- Review the response and optionally insert it after the source, copy it, or discard it.
- Insert responses through the editor with normal undo and autosave. Insertion is blocked if the note or collection changed.
- Store an API key using operating-system encryption, or use OPENAI_API_KEY. Choose an API model available to your project.
- Cancel pending requests; requests also have a two-minute timeout and are not automatically retried.
- Keep renamed notes selected during filesystem notifications.

See [OpenAI setup and usage](openai.md). No collection migration or index rebuild is required.

## Validation

- `npm test`: 341 passed, 8 failed. One PDF attachment index assertion failed; seven MCP HTTP tests could not connect to localhost (EACCES).
- All seven OpenAI service tests passed within that run. Requests are mocked; no API credits were consumed.
- `npm run test:e2e -- e2e/openai.spec.js e2e/autosave.spec.js`: blocked by Electron launch failures in this environment. Interactive UI verification remains outstanding.
- `git diff --check`: passed.

## Publishing status

The unpacked Windows application was built locally in `dist/win-unpacked` and verified to contain version 2.1.0 and the OpenAI modules. The NSIS installer could not be completed because this environment cannot launch `makensis.exe`. A downloadable installer release remains outstanding.
