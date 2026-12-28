import { isNewerVersion } from '../shared/semver';
import { getUpdateCache, setUpdateCache } from '../shared/storage';
import type { UpdateCache } from '../shared/types';

export const GITHUB_REPO = 'oulan1/ouWave';
export const RELEASES_LATEST_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
export const REPO_URL = `https://github.com/${GITHUB_REPO}`;
export const UPDATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  content_type?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubReleaseAsset[];
}

export function getCurrentVersion(): string {
  return chrome.runtime.getManifest().version;
}

export function updateBadge(hasUpdate: boolean): void {
  if (hasUpdate) {
    chrome.action.setBadgeText({ text: 'NEW' }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ color: '#7C3AED' }).catch(() => {});
    chrome.action.setBadgeTextColor?.({ color: '#FFFFFF' }).catch(() => {});
  } else {
    chrome.action.setBadgeText({ text: '' }).catch(() => {});
  }
}

export async function checkForUpdates(force = false): Promise<UpdateCache> {
  const cached = await getUpdateCache();
  const currentVersion = getCurrentVersion();
  const now = Date.now();

  if (!force && cached.lastCheckedAt > 0 && now - cached.lastCheckedAt < UPDATE_CACHE_TTL_MS) {
    const stillNewer = cached.latestVersion
      ? isNewerVersion(cached.latestVersion, currentVersion)
      : false;
    const synced: UpdateCache = { ...cached, hasUpdate: stillNewer };
    updateBadge(stillNewer);
    return synced;
  }

  try {
    const res = await fetch(RELEASES_LATEST_URL, {
      headers: { Accept: 'application/vnd.github+json' },
    });

    if (!res.ok) {
      // Keep previous cached metadata (avoid flapping on 404 before first release or rate-limit)
      const next: UpdateCache = { ...cached, lastCheckedAt: now };
      await setUpdateCache(next);
      return next;
    }

    const data = (await res.json()) as GitHubReleaseResponse;
    if (data.draft || !data.tag_name) {
      const next: UpdateCache = { ...cached, lastCheckedAt: now, hasUpdate: false };
      await setUpdateCache(next);
      updateBadge(false);
      return next;
    }

    const latestVersion = data.tag_name.replace(/^v/i, '').trim();
    const hasUpdate = isNewerVersion(latestVersion, currentVersion);
    const zipAsset = (data.assets ?? []).find(
      (a) =>
        typeof a.browser_download_url === 'string' &&
        (a.name?.toLowerCase().endsWith('.zip') ||
          a.content_type?.includes('zip')),
    );

    const exeAsset = (data.assets ?? []).find(
      (a) =>
        typeof a.browser_download_url === 'string' &&
        a.name?.toLowerCase().endsWith('.exe'),
    );

    const next: UpdateCache = {
      lastCheckedAt: now,
      latestVersion,
      releaseUrl: data.html_url ?? `${REPO_URL}/releases/latest`,
      zipAssetUrl: zipAsset?.browser_download_url ?? null,
      exeAssetUrl: exeAsset?.browser_download_url ?? null,
      hasUpdate,
    };

    await setUpdateCache(next);
    updateBadge(hasUpdate);
    return next;
  } catch {
    return cached;
  }
}

export async function openExtensionsTab(): Promise<void> {
  // Check if an extensions tab is already open across Chromium forks (ignore unsupported schemes)
  for (const pattern of ['chrome://extensions/*', 'brave://extensions/*', 'edge://extensions/*', 'opera://extensions/*']) {
    try {
      const existing = await chrome.tabs.query({ url: pattern });
      if (existing.length > 0 && existing[0].id) {
        await chrome.tabs.update(existing[0].id, { active: true });
        if (existing[0].windowId) {
          await chrome.windows.update(existing[0].windowId, { focused: true });
        }
        return;
      }
    } catch {
      // Unsupported scheme on this browser fork — continue
    }
  }
  try {
    await chrome.tabs.create({ url: 'chrome://extensions', active: true });
  } catch {
    // Last-resort fallback
  }
}

export async function performUpdate(): Promise<{ ok: boolean; usedFallback: boolean }> {
  const cache = await checkForUpdates(false);
  let usedFallback = false;

  const targetUrl = cache.exeAssetUrl ?? cache.zipAssetUrl;
  const filename = cache.exeAssetUrl ? 'ouWave-Updater.exe' : 'ouWave-update.zip';

  if (targetUrl) {
    try {
      await chrome.downloads.download({
        url: targetUrl,
        filename,
        saveAs: false,
      });
    } catch {
      usedFallback = true;
      await chrome.tabs.create({ url: cache.releaseUrl ?? `${REPO_URL}/releases/latest` });
    }
  } else {
    usedFallback = true;
    await chrome.tabs.create({ url: cache.releaseUrl ?? `${REPO_URL}/releases/latest` });
  }

  // Open browser extensions page so user can immediately reload unpacked folder
  await openExtensionsTab();

  return { ok: true, usedFallback };
}
