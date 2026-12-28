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
  pause?: (...args: unknown[]) => unknown;
  getCurrentSound?: () => { id?: number } | null;
}

/**
 * Discovers SoundCloud's own internal playManager dynamically from loaded webpack modules
 * (zero hardcoded module IDs). Returns null cleanly if SC changes its bundler.
 */
function findWebpackPlayManager(): ScPlayManagerCandidate | null {
  try {
    const win = window as unknown as Record<string, unknown>;
    const jsonp = win.webpackJsonp;
    if (!Array.isArray(jsonp)) return null;

    let reqFn: { c?: Record<string, { exports?: unknown }> } | null = null;
    jsonp.push([
      [`__ouwave_probe_${Date.now()}__`],
      {},
      (req: { c?: Record<string, { exports?: unknown }> }) => {
        reqFn = req;
      },
    ]);

    const cache = (reqFn as { c?: Record<string, { exports?: unknown }> } | null)?.c;
    if (!cache) return null;

    for (const key of Object.keys(cache)) {
      const exp = cache[key]?.exports;
      if (!exp || (typeof exp !== 'object' && typeof exp !== 'function')) continue;

      const candidates: unknown[] = [exp];
      const rec = exp as Record<string, unknown>;
      if (rec.default) candidates.push(rec.default);
      if (rec.playManager) candidates.push(rec.playManager);

      for (const c of candidates) {
        if (!c || typeof c !== 'object') continue;
        const obj = c as ScPlayManagerCandidate;
        if (
          typeof obj.play === 'function' &&
          typeof obj.getCurrentSound === 'function' &&
          typeof obj.pause === 'function'
        ) {
          return obj;
        }
      }
    }
  } catch {
    // Ignore — strategy 3 SPA fallback will handle playback
  }
  return null;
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

function getWebiDoc(): Document | null {
  try {
    const iframe = document.querySelector<HTMLIFrameElement>(
      'iframe.webiIframeV2Layout, iframe.webiIframe',
    );
    const doc = iframe?.contentDocument;
    if (!doc || !doc.body) return null;
    if (doc.location?.pathname?.includes('/pages/standby')) return null;
    return doc;
  } catch {
    return null;
  }
}

function findTrackHeroPlayBtn(targetPath: string): HTMLElement | null {
  // 1. Same-origin webiIframe track page
  const webi = getWebiDoc();
  if (webi) {
    const webiPath = normPath(webi.location?.pathname ?? '');
    if (!targetPath || webiPath === targetPath || webiPath.endsWith(targetPath)) {
      const headers = webi.querySelectorAll<HTMLElement>('section[aria-label="Track header"]');
      for (const sec of headers) {
        for (const btn of sec.querySelectorAll<HTMLElement>('button')) {
          const r = btn.getBoundingClientRect();
          if (r.width >= 38 && r.height >= 38 && Math.abs(r.width - r.height) <= 12) {
            return btn;
          }
        }
      }
    }
  }

  // 2. Classic SoundCloud track page hero
  if (!targetPath || normPath(location.pathname) === targetPath) {
    const btn = document.querySelector<HTMLElement>(
      '.fullListenHero .sc-button-play, .soundHeader .sc-button-play, #content .fullListenHero .playButton',
    );
    if (btn) return btn;
  }

  return null;
}

let activeAttemptId = 0;

function navigateSpaSilent(pathAndSearch: string): void {
  history.pushState({}, '', pathAndSearch);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * Starts a track inside SoundCloud's OWN native player so plays, listening history (/you/history),
 * Your Playback year-in-review, mobile sync, waveforms, and bottom bar are 100% genuine SC!
 */
export async function playTrackInNativeSc(track: ScTrack): Promise<boolean> {
  const attemptId = ++activeAttemptId;
  const targetPath = normPath(track.permalink_url);
  if (!targetPath) return false;

  // Strategy 1: If track card is already rendered on the current page, click it directly (0ms, no navigation!)
  if (tryClickExistingCardPlay(targetPath)) {
    return true;
  }

  // Strategy 2: Call SoundCloud's internal playManager via loaded webpack module table (0ms, no navigation!)
  const pm = findWebpackPlayManager();
  if (pm && typeof pm.play === 'function') {
    for (const arg of [track.permalink_url, track.id, track]) {
      try {
        pm.play(arg);
        await new Promise((r) => setTimeout(r, 120));
        if (attemptId !== activeAttemptId) return false;
        const cur = pm.getCurrentSound?.();
        if (cur && cur.id === track.id) return true;
      } catch {
        // Try next arg format or Strategy 3
      }
    }
  }

  // Strategy 3: Universal guaranteed fallback — briefly SPA-navigate to the track page, click SC's native Play button,
  // and smoothly return to the feed/discover page!
  const returnUrl = location.pathname + location.search + location.hash;
  const wasOnTarget = normPath(location.pathname) === targetPath;

  if (!wasOnTarget) {
    navigateSpaSilent(targetPath);
  }

  const deadline = Date.now() + 4000;
  let clicked = false;
  while (Date.now() < deadline && attemptId === activeAttemptId) {
    const btn = findTrackHeroPlayBtn(targetPath);
    if (btn) {
      btn.click();
      clicked = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  if (!wasOnTarget && attemptId === activeAttemptId) {
    // Allow SC's player a moment to lock the track before returning to /discover
    await new Promise((r) => setTimeout(r, 220));
    if (attemptId === activeAttemptId && normPath(location.pathname) === targetPath) {
      navigateSpaSilent(returnUrl);
    }
  }

  return clicked;
}
