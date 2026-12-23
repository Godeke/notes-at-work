const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { test: base, expect } = require('@playwright/test');
const { _electron: electron } = require('playwright');

async function waitForAppWindow(electronApp) {
  const deadline = Date.now() + 15000;
  let lastWindow = null;

  while (Date.now() < deadline) {
    const windows = electronApp.windows();
    for (const candidate of windows) {
      lastWindow = candidate;
      const hasApi = await candidate.evaluate(() => Boolean(window.api)).catch(() => false);
      if (hasApi) return candidate;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  return lastWindow || electronApp.firstWindow();
}

async function writeNote(notePath, title, body) {
  const now = new Date().toISOString();
  const content = [
    '---',
    `title: ${title}`,
    `created_at: ${now}`,
    `updated_at: ${now}`,
    '---',
    body
  ].join('\n');
  await fs.writeFile(notePath, content, 'utf8');
}

async function createTestCollection() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-at-work-e2e-'));
  const appDataRoot = path.join(root, 'appdata');
  const collectionRoot = path.join(root, 'collection');
  const notesDir = path.join(collectionRoot, 'data', 'notes');
  const indexesDir = path.join(collectionRoot, 'data', 'indexes');
  const attachmentsDir = path.join(collectionRoot, 'data', 'attachments');
  const configPath = path.join(root, 'config.json');

  await fs.mkdir(notesDir, { recursive: true });
  await fs.mkdir(indexesDir, { recursive: true });
  await fs.mkdir(attachmentsDir, { recursive: true });
  await fs.mkdir(appDataRoot, { recursive: true });

  await writeNote(
    path.join(notesDir, 'home.md'),
    'Home',
    '# Home\n\n[[wsl2-and-kubernetes-script]]'
  );
  await writeNote(
    path.join(notesDir, 'wsl2-and-kubernetes-script.md'),
    'WSL2 and Kubernetes Script',
    '# WSL2 and Kubernetes Script\n\nInitial content for autosave testing.'
  );

  await fs.writeFile(configPath, JSON.stringify({
    currentCollection: collectionRoot,
    recentCollections: [collectionRoot],
    maxRecentCollections: 10
  }, null, 2), 'utf8');

  return {
    root,
    appDataRoot,
    collectionRoot,
    notesDir,
    indexesDir,
    attachmentsDir,
    configPath
  };
}

// Electron ignores APPDATA on Windows, so without this switch the app would
// write its logs and MCP token to the real user's profile.
function appArgs(appContext) {
  const entry = process.env.NOTES_AT_WORK_TEST_EXECUTABLE ? [] : [path.join(__dirname, '..')];
  return [...entry, `--user-data-dir=${path.join(appContext.appDataRoot, 'profile')}`];
}

async function createNoteViaApi(page, appContext, title, content = '') {
  const created = await page.evaluate(({ title: nextTitle, content: nextContent }) => {
    return window.api.createNote(nextTitle, nextContent);
  }, { title, content });

  return {
    ...created,
    absolutePath: path.join(appContext.collectionRoot, created.path.replace(/\//g, path.sep))
  };
}

async function readCollectionFile(appContext, relPath) {
  const absolutePath = path.join(appContext.collectionRoot, relPath.replace(/\//g, path.sep));
  return fs.readFile(absolutePath, 'utf8');
}

const test = base.extend({
  appContext: async ({}, use) => {
    const context = await createTestCollection();
    try {
      await use(context);
    } finally {
      await fs.rm(context.root, { recursive: true, force: true });
    }
  },

  electronApp: async ({ appContext }, use) => {
    const app = await electron.launch({
      ...(process.env.NOTES_AT_WORK_TEST_EXECUTABLE ? { executablePath: process.env.NOTES_AT_WORK_TEST_EXECUTABLE } : {}),
      args: appArgs(appContext),
      env: {
        ...process.env,
        APPDATA: appContext.appDataRoot,
        LOCALAPPDATA: appContext.appDataRoot,
        NOTES_AT_WORK_CONFIG_PATH: appContext.configPath,
        NOTES_AT_WORK_AUTOSAVE_MS: '1500',
        NOTES_AT_WORK_CAPTURE_SHORTCUT: 'Control+Alt+Shift+F12'
      }
    });

    try {
      await use(app);
    } finally {
      // Conflict tests intentionally retain unsaved buffers. Their disposable
      // windows must not go through the production close-save gate at teardown.
      if (app.process().exitCode === null) {
        await app.evaluate(({ BrowserWindow }) => {
          for (const window of BrowserWindow.getAllWindows()) window.destroy();
        }).catch(() => {});
      }
      await app.close();
    }
  },

  page: async ({ electronApp }, use) => {
    const page = await waitForAppWindow(electronApp);
    await page.waitForLoadState('domcontentloaded');
    await page.waitForFunction(() => Boolean(window.api));
    await page.waitForFunction(() => Object.keys(window.slugToPath || {}).length > 0);
    await use(page);
  },

  createNote: async ({ page, appContext }, use) => {
    await use((title, content = '') => createNoteViaApi(page, appContext, title, content));
  },

  readCollectionNote: async ({ appContext }, use) => {
    await use((relPath) => readCollectionFile(appContext, relPath));
  }
});

module.exports = {
  appArgs,
  test,
  expect,
  createNoteViaApi,
  readCollectionFile
};
