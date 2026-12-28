import type { ScTrack } from '../shared/types';

function normPath(url?: string): string {
  if (!url) return '';
  try {
    return decodeURIComponent(new URL(url, location.origin).pathname)
      .replace(/^\/n(?=\/)/, '')
      .replace(/\/+$/, '')
      .toLowerCase();
  } catch {
    return '';
  }
}

interface ScPlayManagerCandidate {
  play?: (...args: unknown[]) => unknown;
  playSound?: (...args: unknown[]) => unknown;
  pause?: (...args: unknown[]) => unknown;
  seekTo?: (...args: unknown[]) => unknown;
  getCurrentSound?: () => { id?: number } | null;
  getCurrentSoundIndex?: () => number;
  getCurrent?: () => { id?: number } | null;
}

let cachedManager: ScPlayManagerCandidate | null = null;
let cachedQueueManager: { add?: (...args: unknown[]) => unknown; play?: (...args: unknown[]) => unknown } | null = null;

function collectWebpackChunkArrays(): { name: string; arr: unknown[] }[] {
  const out: { name: string; arr: unknown[] }[] = [];
  const win = window as unknown as Record<string, unknown>;
  try {
    for (const k of Object.keys(win)) {
      if (!/^webpack/i.test(k)) continue;
      const val = win[k];
      if (Array.isArray(val)) out.push({ name: k, arr: val });
    }
  } catch {
    // Ignore restricted properties
  }
  return out;
}

/**
 * Discovers SoundCloud's own internal playManager dynamically from loaded Webpack 4/5 chunks
 * (zero hardcoded module IDs, zero page navigation).
 */
function findWebpackPlayManager(): {
  manager: ScPlayManagerCandidate | null;
  diag: string;
} {
  if (cachedManager) return { manager: cachedManager, diag: 'cached' };

  const chunks = collectWebpackChunkArrays();
  if (chunks.length === 0) {
    return { manager: null, diag: 'no-webpack-globals' };
  }

  let scannedModules = 0;
  for (const chunk of chunks) {
    try {
      let reqFn: { c?: Record<string, { exports?: unknown }> } | null = null;
      chunk.arr.push([
        [`__ouwave_probe_${Date.now()}__`],
        {},
        (req: { c?: Record<string, { exports?: unknown }> }) => {
          reqFn = req;
        },
      ]);

      const cache = (reqFn as { c?: Record<string, { exports?: unknown }> } | null)?.c;
      if (!cache) continue;

      const keys = Object.keys(cache);
      scannedModules += keys.length;

      for (const key of keys) {
        const exp = cache[key]?.exports;
        if (!exp || (typeof exp !== 'object' && typeof exp !== 'function')) continue;

        const candidates: unknown[] = [exp];
        const rec = exp as Record<string, unknown>;
        if (rec.default) candidates.push(rec.default);
        if (rec.playManager) candidates.push(rec.playManager);
        if (rec.player) candidates.push(rec.player);

        for (const c of candidates) {
          if (!c || typeof c !== 'object') continue;
          const obj = c as ScPlayManagerCandidate;
          const hasPlay = typeof obj.play === 'function' || typeof obj.playSound === 'function';
          const hasIdentity =
            typeof obj.getCurrentSound === 'function' ||
            typeof obj.getCurrent === 'function' ||
            typeof obj.getCurrentSoundIndex === 'function';
          const hasControl = typeof obj.pause === 'function' || typeof obj.seekTo === 'function';
          if (hasPlay && hasIdentity && hasControl) {
            cachedManager = obj;
            console.info('[ouWave] Found native SC playManager via', chunk.name, 'module', key);
            return { manager: obj, diag: `found:${chunk.name}:${key}` };
          }
          if (!cachedQueueManager && typeof (obj as { add?: unknown }).add === 'function' && hasPlay) {
            cachedQueueManager = obj as { add?: (...args: unknown[]) => unknown; play?: (...args: unknown[]) => unknown };
          }
        }
      }
    } catch {
      // Try next chunk array
    }
  }

  return {
    manager: null,
    diag: `chunks=${chunks.map((c) => c.name).join(',')};modules=${scannedModules}`,
  };
}

function tryClickExistingCardPlay(targetPath: string): boolean {
  if (!targetPath) return false;
  const links = document.querySelectorAll<HTMLAnchorElement>('a[href]');
  for (const a of links) {
    if (normPath(a.getAttribute('href') ?? undefined) !== targetPath) continue;
    const card = a.closest(
      '.playableTile, .soundList__item, .compactTrackListItem, .trackItem, .sound, .heroPlayable',
    );
    if (!card) continue;
    const btn = card.querySelector<HTMLElement>(
      '.sc-button-play, a.playButton, button.playButton',
    );
    if (btn) {
      btn.click();
      return true;
    }
  }
  return false;
}

/**
 * Plays a track inside SoundCloud's OWN native player strictly IN-PLACE
 * (NO tab navigation, NO infinite URL loops!).
 */
export async function playTrackInNativeSc(
  track: ScTrack,
): Promise<{ ok: boolean; reason?: string; diag?: string }> {
  const targetPath = normPath(track.permalink_url);
  if (!targetPath) return { ok: false, reason: 'no-permalink' };

  // Strategy 1: If a playable card for this track is already in the page DOM, click Play (0ms!)
  if (tryClickExistingCardPlay(targetPath)) {
    return { ok: true, diag: 'dom-card' };
  }

  // Strategy 2: Call SoundCloud's internal playManager from loaded Webpack 4/5 modules (0ms, no navigation!)
  const { manager: pm, diag } = findWebpackPlayManager();
  if (pm) {
    const playFn = typeof pm.play === 'function' ? pm.play.bind(pm) : pm.playSound?.bind(pm);
    if (playFn) {
      const soundArgs: unknown[] = [
        track.permalink_url,
        track.id,
        `soundcloud:tracks:${track.id}`,
        track,
      ];
      for (const arg of soundArgs) {
        try {
          playFn(arg);
          await new Promise((r) => setTimeout(r, 140));
          const cur = pm.getCurrentSound?.() ?? pm.getCurrent?.();
          if (cur && cur.id === track.id) {
            return { ok: true, diag: 'playManager' };
          }
        } catch {
          // Try next argument format
        }
      }
      console.info('[ouWave] playManager found but rejected args:', diag);
      return { ok: false, reason: 'playmanager-rejected', diag };
    }
  }

  console.info('[ouWave] Native playManager not found:', diag);
  return { ok: false, reason: 'no-native-controller', diag };
}
