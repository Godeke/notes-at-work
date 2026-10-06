# Workflow release readiness

The release objective is all twelve goals in `feature-roadmap.md`, preserving direct Markdown editing, responsive interaction, keyboard access, and source files. The 2.0 work is committed and merged with the upstream menu additions for release 2.0.1.

## 2.0.1 release verification

- Unit regression: 56 suites / 342 tests passed.
- Development Electron regression: 94 passed, one native-shortcut case skipped, and one overly broad Manual heading selector failed. The selector was narrowed to the dialog title; all three menu cases then passed against the packaged executable.
- Packaged Electron verification: 20 passed / one native-shortcut case skipped, covering menus, export, PDF/image OCR and quick capture.
- Windows x64 NSIS installer build succeeded with version 2.0.1.
- Installer SHA-256: `056d30da32c386f7ceba011fd00d768eda6d3be50d143cd2bd30820b906ab76a`.

## Earlier evidence

- Complete development Electron regression: 92 cases passed together after the autosave, workspace, and scroll-test corrections.
- Latest unit run: 56 suites / 342 tests passed, including aggregate attachment-restoration yielding.
- Latest Windows unpacked build: `npm run dist:dir` succeeded.
- Latest packaged workflows: 23 cases passed for export, PDF/image OCR, filtered and saved searches, and capture. One opt-in native-keyboard case was explicitly skipped.
- Attachment scale check: 300 generated PDFs / 9,000 pages, search p95 0.88 ms, total cache restoration 254 ms, maximum sampled timer delay 16.28 ms. This measures generated text PDFs, not all real-world document types.

## Requirement audit

| Goal | Direct evidence | Assessment |
| --- | --- | --- |
| 1. Heading navigation | `e2e/heading-navigation.spec.js`, parser unit checks | Verified: current Markdown headings, filtering, navigation, unchanged source. |
| 2. Markdown templates | `e2e/templates.spec.js`, template unit checks | Verified: ordinary Markdown templates, variables, insertion/Undo, source preservation. |
| 3. Daily notes/timestamps | `e2e/daily-notes.spec.js`, daily-note unit checks | Verified: idempotent opens, optional template, pending edits, timestamp Undo. |
| 4. Copying content | `e2e/note-copy.spec.js`, clipboard unit checks | Verified: actual HTML/plain-text clipboard, unsaved content, unchanged source. Third-party paste appearance varies. |
| 5. Search filters | `e2e/search-filters.spec.js`, filter/service unit checks | Verified: title/tag/date/task filters, indexed metadata, validation and keyboard opening. |
| 6. Saved searches | `e2e/saved-searches.spec.js`, saved-search unit checks | Verified: persistence, edit/delete, live results, collection isolation. Definitions are profile-local. |
| 7. Quick capture | `e2e/quick-capture.spec.js`, capture/focus unit checks | Incomplete verification: IPC activation, saves, drafts, conflicts and return pass; native keyboard activation/return has not been established. |
| 8. Workspace restoration | `e2e/workspace.spec.js`, workspace unit checks | Verified: independent edits, positions, process restart, collection switch, conflicts. Second pane replaces preview. |
| 9. Document export | `e2e/note-export.spec.js`, export unit checks, PDF rendering inspection | Verified initial scope: HTML/PDF, current content, local raster images, explicit references. Mermaid remains source; remote/SVG assets are not bundled. |
| 10. Web capture | `e2e/web-capture.spec.js`, fetch/conversion unit checks | Verified fetched-HTML scope: provenance, inert conversion, review/edit, failures retain text. Login/JavaScript-generated content is outside this first delivery. |
| 11. PDF attachment search | `e2e/pdf-search.spec.js`, extraction/index unit checks, packaged runtime, scale measurement | Verified: worker extraction, page results/viewing, filters, cache, statuses/retry, invalidation, source preservation. |
| 12. Image/scanned-PDF OCR | `e2e/pdf-search.spec.js`, real image/scan unit checks, packaged runtime | Verified bounded English recognition: indexed text/provenance, progress, retry/cache, process restart, local-only recognition worker. Accuracy depends on source quality. |

## Remaining gate

Physical global-shortcut activation and return require an interactive Windows desktop. The opt-in test first checks registration and native foreground ownership. In this automated environment Electron reported focus, but the native foreground HWND differed and SetForegroundWindow returned false. An injected chord without that prerequisite is inconclusive.

Run the Windows global-shortcut test with `NOTES_AT_WORK_TEST_NATIVE_KEYS=1` on a desktop where the test application can own foreground focus, or verify the configured shortcut manually from another app, save a capture, and confirm return focus. Do not mark the twelve-goal objective complete until this gate has direct evidence. The packaged executable is `dist/win-unpacked/NotesAtWork.exe`; the 2.0.1 installer is `dist/NotesAtWork Setup 2.0.1.exe`. The native keyboard gate remains unverified.
