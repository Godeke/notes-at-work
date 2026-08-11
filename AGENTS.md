# Repository Guidelines

## Project Structure & Module Organization

NotesAtWork is a CommonJS Electron application. `main.js` owns the main process, `preload.js` exposes the renderer bridge, and `renderer/` contains browser-side code. Core note, index, search, import, autosave, and MCP logic lives in `src/`. Command-line entry points are in `cli/`; utilities are grouped under `scripts/`. Jest tests live in `__tests__/`, Playwright specs in `e2e/`, and older/manual scripts in `tests/`. Documentation belongs in `docs/` or `specs/`. Treat `data/` as local content and `dist/`, indexes, and test output as generated artifacts.

## Build, Test, and Development Commands

- `npm install` installs the locked dependencies.
- `npm start` launches the Electron app.
- `npm test` runs Jest serially; this is the standard unit/integration check.
- `npm run test:e2e` runs headless Playwright Electron tests; use `npm run test:e2e:headed` for debugging.
- `npm run test:service` exercises the notes service from the CLI.
- `npm run rebuild-index` regenerates local search indexes.
- `npm run dist:dir` creates an unpacked Windows build; `npm run dist` creates the NSIS installer in `dist/`.

The `lint` script is currently a placeholder, so do not report it as a substantive validation step.

## Coding Style & Naming Conventions

Follow existing JavaScript style: two-space indentation, semicolons, single quotes, `const`/`let`, and CommonJS modules. Use `PascalCase` for classes, `camelCase` for functions and variables, and descriptive filenames such as `searchManager.js`. Keep filesystem operations asynchronous and dependencies injectable for isolated tests. Avoid unrelated formatting churn; no formatter is enforced.

## Testing Guidelines

Use Jest `*.test.js` suites under `__tests__/` and Playwright `*.spec.js` tests under `e2e/`. Tests that write notes or indexes must use dedicated temporary directories and clean them in hooks. Run `npm test` for every change; also run Playwright for renderer, IPC, autosave, navigation, or preview changes. No coverage threshold is configured, but new behavior and regressions need focused tests.

## Commit & Pull Request Guidelines

Recent history uses short, imperative subjects such as `Add create and open option on drop`; release commits use the bare version (for example, `1.4.1`). Keep each commit focused. Pull requests should explain the user-visible effect, list verification commands, link related issues or task documents, and include screenshots for UI changes. Call out migrations, index rebuilds, configuration changes, and manual testing explicitly.

## Security & Local Data

Do not commit `.env` files, private notes, credentials, or generated indexes. MCP endpoints bind locally by design; preserve localhost defaults and document any change that broadens access.
