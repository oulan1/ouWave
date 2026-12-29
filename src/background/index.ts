import { checkForUpdates, openExtensionsTab, performUpdate, updateBadge } from './updater';
import { fetchExternalArtworkDirect } from '../shared/artwork-fallback';
import { fetchRemoteBadgesDirect } from '../shared/badges-registry';
import { getUpdateCache } from '../shared/storage';
import { isNewerVersion } from '../shared/semver';
import type { RuntimeMessage } from '../shared/types';

const SC_SETTINGS_URL = 'https://soundcloud.com/settings';

async function syncBadgeFromCache(): Promise<void> {
  const cache = await getUpdateCache();
  const current = chrome.runtime.getManifest().version;
  const hasUpdate = cache.latestVersion ? isNewerVersion(cache.latestVersion, current) : false;
  updateBadge(hasUpdate);
}

async function getActiveOrFirstSoundCloudTab(): Promise<chrome.tabs.Tab | null> {
  const active = await chrome.tabs.query({
    active: true,
    currentWindow: true,
    url: 'https://soundcloud.com/*',
  });
  if (active.length > 0) return active[0];

  const anySc = await chrome.tabs.query({ url: 'https://soundcloud.com/*' });
  return anySc[0] ?? null;
}

async function sendToScTab(message: RuntimeMessage): Promise<unknown> {
  const tab = await getActiveOrFirstSoundCloudTab();
  if (!tab?.id) return null;
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    return null;
  }
}

async function broadcastToAllScTabs(message: RuntimeMessage): Promise<void> {
  const tabs = await chrome.tabs.query({ url: 'https://soundcloud.com/*' });
  for (const tab of tabs) {
    if (!tab.id) continue;
    chrome.tabs.sendMessage(tab.id, message).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void checkForUpdates(true);
});

chrome.runtime.onStartup.addListener(() => {
  void syncBadgeFromCache();
  void checkForUpdates(false);
});

chrome.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'CHECK_UPDATE') {
    checkForUpdates(Boolean(msg.force))
      .then((cache) => sendResponse({ ok: true, cache }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'PERFORM_UPDATE') {
    performUpdate()
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'OPEN_EXTENSIONS_TAB') {
    openExtensionsTab()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'FIND_EXTERNAL_ARTWORK') {
    fetchExternalArtworkDirect(msg.title, msg.artist)
      .then((url) => sendResponse({ url }))
      .catch(() => sendResponse({ url: null }));
    return true;
  }

  if (msg.type === 'GET_REMOTE_BADGES') {
    fetchRemoteBadgesDirect(Boolean(msg.force))
      .then((badges) => sendResponse({ badges }))
      .catch(() => sendResponse({ badges: null }));
    return true;
  }

  if (msg.type === 'OPEN_SC_SETTINGS') {
    chrome.tabs
      .query({ url: 'https://soundcloud.com/*' })
      .then(async (tabs) => {
        // Never open a new tab if any SoundCloud tab is already open — navigate in-place!
        const activeSc = tabs.find((t) => t.active && t.id) ?? tabs.find((t) => t.id);
        if (activeSc?.id) {
          await chrome.tabs.update(activeSc.id, { active: true });
          if (activeSc.windowId) {
            await chrome.windows.update(activeSc.windowId, { focused: true });
          }
          if (!activeSc.url?.includes('/settings')) {
            try {
              await chrome.tabs.sendMessage(activeSc.id, {
                type: 'NAVIGATE_SC',
                path: '/settings',
              });
            } catch {
              await chrome.tabs.update(activeSc.id, { url: SC_SETTINGS_URL, active: true });
            }
          }
        } else {
          await chrome.tabs.create({ url: SC_SETTINGS_URL });
        }
        sendResponse({ ok: true });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (
    msg.type === 'GET_SC_STATS' ||
    msg.type === 'TRIM_SC_NOW' ||
    msg.type === 'GET_WAVE_DASHBOARD' ||
    msg.type === 'GET_LISTENING_STATS' ||
    msg.type === 'GET_OWNED_PLAYLISTS' ||
    msg.type === 'UNMUTE_ARTIST' ||
    msg.type === 'UNBAN_TRACK'
  ) {
    sendToScTab(msg)
      .then((data) => sendResponse(data))
      .catch(() => sendResponse(null));
    return true;
  }

  if (msg.type === 'RESET_WAVE') {
    broadcastToAllScTabs(msg)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});
