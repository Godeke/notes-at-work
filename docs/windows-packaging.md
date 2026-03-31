# Windows Packaging

This project already ships with an Electron Builder NSIS configuration. The release flow is:

1. Generate the app icon assets:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\generate-app-icon.ps1
```

2. Build a foldered Windows app for a quick smoke test:

```powershell
npm run dist:dir
```

3. Build the Windows installer:

```powershell
npm run dist
```

Artifacts are written to `dist/`.

Current packaging details:

- App ID: `com.notesatwork.copilot`
- Product name: `NotesAtWorkCopilot`
- Target: NSIS x64 installer
- Installer type: assisted install with selectable install directory

Icon assets live in `build/`:

- `build/icon.svg`
- `build/icon.png`
- `build/icon.ico`
