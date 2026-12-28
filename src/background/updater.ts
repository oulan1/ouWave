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

    const next: UpdateCache = {
      lastCheckedAt: now,
      latestVersion,
      releaseUrl: data.html_url ?? `${REPO_URL}/releases/latest`,
      zipAssetUrl: zipAsset?.browser_download_url ?? null,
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
  try {
    const existing = await chrome.tabs.query({ url: 'chrome://extensions/*' });
    if (existing.length > 0 && existing[0].id) {
      await chrome.tabs.update(existing[0].id, { active: true });
      if (existing[0].windowId) {
        await chrome.windows.update(existing[0].windowId, { focused: true });
      }
      return;
    }
  } catch {
    // Fallback to creating a new tab below
  }
  try {
    await chrome.tabs.create({ url: 'chrome://extensions', active: true });
  } catch {
    // Some Chromium forks restrict scheme in rare contexts
  }
}

export async function performUpdate(): Promise<{ ok: boolean; usedFallback: boolean }> {
  const cache = await checkForUpdates(false);
  let usedFallback = false;

  if (cache.zipAssetUrl) {
    try {
      await chrome.downloads.download({
        url: cache.zipAssetUrl,
        filename: 'ouWave-update.zip',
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
