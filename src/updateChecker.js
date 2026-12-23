const LATEST_RELEASE_URL = 'https://api.github.com/repos/Godeke/notes-at-work/releases/latest';
const RELEASE_PAGE_URL = 'https://github.com/Godeke/notes-at-work/releases/tag/';

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value || ''));
  return match ? match.slice(1).map(Number) : null;
}

function isNewerVersion(candidate, current) {
  const next = parseVersion(candidate);
  const installed = parseVersion(current);
  if (!next || !installed) return false;
  const index = next.findIndex((part, i) => part !== installed[i]);
  return index !== -1 && next[index] > installed[index];
}

/**
 * Asks GitHub for the latest published release. Returns null when the current
 * version is up to date. Drafts and prereleases are never returned by GitHub.
 */
async function checkForUpdate({ currentVersion, fetchImpl, url = LATEST_RELEASE_URL, timeoutMs = 10_000 }) {
  const response = await fetchImpl(url, {
    headers: { accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`GitHub returned status ${response.status}`);
  const parts = parseVersion((await response.json()).tag_name);
  if (!parts) throw new Error('GitHub returned an unexpected version');
  const version = parts.join('.');
  if (!isNewerVersion(version, currentVersion)) return null;
  // The page address is built here so a response can't choose what gets opened.
  return { version, pageUrl: `${RELEASE_PAGE_URL}v${version}` };
}

module.exports = { checkForUpdate, isNewerVersion };
