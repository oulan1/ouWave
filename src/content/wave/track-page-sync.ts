import type { ScTrack } from '../../shared/types';

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function normPath(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url, location.origin).pathname.replace(/\/+$/, '').toLowerCase();
  } catch {
    return '';
  }
}

export interface TrackPageHandlers {
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onToggleLike: () => void;
  onOpenLyrics: () => void;
  onInteraction: (label: string) => void;
}

const LYRICS_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 11h12M4 16h8"/><circle cx="18" cy="16" r="2.2" fill="currentColor" stroke="none"/></svg>`;

const TIME_LEAF_RE = /^\d{1,2}:\d{2}$/;

/** Pierces open Shadow DOM roots recursively while skipping ouWave's own Shadow hosts */
function deepQueryAll<T extends Element = HTMLElement>(
  root: ParentNode,
  selector: string,
  out: T[] = [],
): T[] {
  try {
    root.querySelectorAll<T>(selector).forEach((el) => out.push(el));
  } catch {
    // Ignore invalid selector edge cases
  }
  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i];
    if (
      el.id === 'ouwave-wave-host' ||
      el.id === 'ouwave-eq-host' ||
      el.id === 'ouwave-karaoke-host'
    ) {
      continue;
    }
    if (el.shadowRoot) {
      deepQueryAll(el.shadowRoot, selector, out);
    }
  }
  return out;
}

/**
 * Syncs BOTH classic (.fullListenHero) and redesigned React track hero pages when viewing
 * the currently playing «Моя волна» track: Play/Pause, Like, elapsed time, orange waveform
 * overlay + playhead, seek capture, AND circular Karaoke/Lyrics button right next to `...`.
 */
export class TrackPageSync {
  private handlers: TrackPageHandlers;
  private active = false;
  private duration = 0;
  private playing = false;
  private attachedHero: HTMLElement | null = null;
  private attachedWaveform: HTMLElement | null = null;
  private syncedTimeEl: HTMLElement | null = null;
  private origTimeText = '0:00';
  private lyricsBtn: HTMLButtonElement | null = null;
  private bottomLyricsBtn: HTMLButtonElement | null = null;
  private styleInjected = false;

  constructor(handlers: TrackPageHandlers) {
    this.handlers = handlers;
  }

  private ensureStyle(): void {
    if (this.styleInjected || document.getElementById('ouwave-track-sync-style')) return;
    this.styleInjected = true;
    const style = document.createElement('style');
    style.id = 'ouwave-track-sync-style';
    style.textContent = `
      .ouwave-wf-overlay {
        position: absolute;
        inset: 0 auto 0 0;
        background: linear-gradient(90deg, rgba(255, 85, 0, 0.24), rgba(255, 85, 0, 0.38));
        border-right: 2px solid #ff5500;
        pointer-events: none;
        z-index: 4;
        transition: width 0.14s linear;
      }
      .ouwave-lyrics-circle {
        width: 34px;
        height: 34px;
        border-radius: 9999px;
        border: 1px solid rgba(255, 85, 0, 0.6);
        background: rgba(255, 85, 0, 0.14);
        color: #ff5500;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        margin: 0 4px;
        flex-shrink: 0;
        vertical-align: middle;
        align-self: center;
        position: relative;
        z-index: 5;
        transition: background-color 0.14s ease, transform 0.12s ease, border-color 0.14s ease;
      }
      .ouwave-lyrics-circle:hover {
        background: rgba(255, 85, 0, 0.26);
        border-color: #ff5500;
        transform: scale(1.06);
      }
      .ouwave-lyrics-circle.bottom {
        width: 28px;
        height: 28px;
        margin: 0 6px;
      }
      .ouwave-lyrics-sidebar-btn {
        width: 100%;
        height: 40px;
        margin: 12px 0;
        padding: 0 16px;
        border-radius: 6px;
        border: 1px solid rgba(255, 85, 0, 0.55);
        background: rgba(255, 85, 0, 0.12);
        color: #ff6a1f;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        cursor: pointer;
        box-sizing: border-box;
        transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
      }
      .ouwave-lyrics-sidebar-btn:hover {
        background: rgba(255, 85, 0, 0.22);
        border-color: #ff5500;
        color: #ffffff;
        transform: translateY(-1px);
      }
      body.theme-light .ouwave-lyrics-sidebar-btn {
        background: rgba(255, 85, 0, 0.08);
        color: #e64d00;
      }
      body.theme-light .ouwave-lyrics-sidebar-btn:hover {
        background: #ff5500;
        color: #ffffff;
      }
      .ouwave-lyrics-circle.floating {
        position: fixed;
        right: 24px;
        bottom: 66px;
        width: auto;
        height: 40px;
        padding: 0 16px;
        gap: 8px;
        border-radius: 9999px;
        z-index: 99990;
        background: rgba(24, 24, 28, 0.94);
        border: 1.5px solid #ff5500;
        color: #ffffff;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 85, 0, 0.22);
      }
      body.theme-light .ouwave-lyrics-circle {
        background: rgba(255, 85, 0, 0.08);
      }
      .ouwave-hero-play-active {
        background-color: #ff5500 !important;
        border-color: #ff5500 !important;
        color: #ffffff !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  private unbindHero(): void {
    if (this.syncedTimeEl) {
      if (this.syncedTimeEl.isConnected) {
        this.syncedTimeEl.textContent = this.origTimeText;
      }
      this.syncedTimeEl = null;
    }
    if (this.attachedHero) {
      this.attachedHero.removeEventListener('click', this.onHeroClickCapture, true);
      this.attachedHero.querySelectorAll('.ouwave-hero-play-active').forEach((el) => {
        el.classList.remove('ouwave-hero-play-active');
      });
      this.attachedHero = null;
    }
    if (this.attachedWaveform) {
      this.attachedWaveform.removeEventListener('click', this.onWaveformClickCapture, true);
      this.attachedWaveform.querySelector('.ouwave-wf-overlay')?.remove();
      this.attachedWaveform = null;
    }
  }

  isViewingTrack(track: ScTrack | null): boolean {
    if (!track) return false;
    const currentPath = location.pathname.replace(/\/+$/, '').toLowerCase();
    const trackPath = normPath(track.permalink_url);
    return Boolean(currentPath && trackPath && currentPath === trackPath);
  }

  /** Finds the track hero card for BOTH classic SC and redesigned React track pages */
  private findHeroElement(): HTMLElement | null {
    const classic = document.querySelector<HTMLElement>(
      '.fullListenHero, .soundHeader, #content .sound__hero',
    );
    if (classic) return classic;

    // Redesigned track hero: walk up from #content h1 until ancestor contains a wide waveform canvas/time label
    const h1 = document.querySelector<HTMLElement>('#content h1');
    if (!h1) return null;
    let cur: HTMLElement | null = h1.parentElement;
    for (let depth = 0; cur && depth < 7 && cur.id !== 'content'; depth += 1) {
      const hasCanvas = Array.from(cur.querySelectorAll('canvas')).some(
        (c) => c.getBoundingClientRect().width >= 200,
      );
      if (hasCanvas) return cur;
      cur = cur.parentElement;
    }
    return h1.closest('section, article, header') as HTMLElement | null;
  }

  private findElapsedTimeEl(hero: HTMLElement): HTMLElement | null {
    const classic = hero.querySelector<HTMLElement>(
      '.waveform__timePassed, .waveformTime__passed',
    );
    if (classic) return (classic.querySelector('span:last-child') as HTMLElement | null) ?? classic;

    // Fallback: locate leaf elements displaying "0:00" .. "59:59" inside hero (top one is elapsed, bottom one is duration)
    const timeLeaves: HTMLElement[] = [];
    const walker = document.createTreeWalker(hero, NodeFilter.SHOW_ELEMENT);
    let node = walker.nextNode() as HTMLElement | null;
    while (node) {
      if (
        node.children.length === 0 &&
        !node.classList.contains('ouwave-wf-overlay') &&
        TIME_LEAF_RE.test(node.textContent?.trim() ?? '')
      ) {
        const rect = node.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && rect.width < 90) {
          timeLeaves.push(node);
        }
      }
      node = walker.nextNode() as HTMLElement | null;
    }
    if (timeLeaves.length === 0) return null;
    // Pick the topmost time indicator (on SC hero, elapsed time sits above duration!)
    timeLeaves.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    return timeLeaves[0];
  }

  private findWaveformEl(hero: HTMLElement): HTMLElement | null {
    const classic = hero.querySelector<HTMLElement>('.waveform__scene, .waveform');
    if (classic) return classic;

    // Fallback: parent container of the widest <canvas> inside hero
    let best: HTMLCanvasElement | null = null;
    let bestW = 0;
    for (const c of hero.querySelectorAll('canvas')) {
      const w = c.getBoundingClientRect().width;
      if (w >= 200 && w > bestW) {
        best = c;
        bestW = w;
      }
    }
    return best?.parentElement ?? null;
  }

  private findHeroPlayBtn(hero: HTMLElement): HTMLElement | null {
    const classic = hero.querySelector<HTMLElement>('.sc-button-play, .playButton');
    if (classic) return classic;

    // Fallback: large circular Play button (>= 40x40) near top-left of hero
    for (const btn of hero.querySelectorAll<HTMLElement>('button')) {
      const r = btn.getBoundingClientRect();
      if (r.width >= 40 && r.height >= 40 && Math.abs(r.width - r.height) <= 10) {
        return btn;
      }
    }
    return null;
  }

  syncTrackHero(params: {
    track: ScTrack | null;
    active: boolean;
    playing: boolean;
    liked: boolean;
    currentTime: number;
    duration: number;
  }): void {
    this.ensureStyle();
    this.playing = params.playing;
    this.duration = params.duration > 0 ? params.duration : (params.track?.duration ?? 0) / 1000;

    const matchesPage = params.active && this.isViewingTrack(params.track);
    this.active = matchesPage;

    if (!matchesPage || !params.track) {
      this.unbindHero();
      return;
    }

    const hero = this.findHeroElement();
    if (!hero) return;

    if (this.attachedHero !== hero) {
      this.unbindHero();
      this.attachedHero = hero;
      hero.addEventListener('click', this.onHeroClickCapture, true);
    }

    // Play/Pause button sync
    const playBtn = this.findHeroPlayBtn(hero);
    if (playBtn) {
      playBtn.classList.toggle('sc-button-pause', params.playing);
      playBtn.classList.toggle('playing', params.playing);
      playBtn.classList.toggle('ouwave-hero-play-active', params.playing);
      playBtn.setAttribute(
        'aria-label',
        params.playing ? 'Пауза (Моя волна)' : 'Воспроизвести (Моя волна)',
      );
      playBtn.setAttribute(
        'title',
        params.playing ? 'Пауза (Моя волна)' : 'Воспроизвести (Моя волна)',
      );
    }

    // Hero like button
    const likeBtn = document.querySelector<HTMLElement>(
      '.listenEngagement .sc-button-like, .fullListenHero .sc-button-like',
    );
    if (likeBtn) {
      likeBtn.classList.toggle('sc-button-selected', params.liked);
    }

    // Elapsed time sync (works for classic AND redesigned hero!)
    const timeEl = this.findElapsedTimeEl(hero);
    if (timeEl) {
      if (this.syncedTimeEl !== timeEl) {
        if (this.syncedTimeEl?.isConnected) {
          this.syncedTimeEl.textContent = this.origTimeText;
        }
        this.syncedTimeEl = timeEl;
        this.origTimeText = timeEl.textContent ?? '0:00';
      }
      const formatted = fmtTime(params.currentTime);
      if (timeEl.textContent !== formatted) {
        timeEl.textContent = formatted;
      }
    }

    // Orange waveform progress overlay & playhead
    const waveform = this.findWaveformEl(hero);
    if (waveform) {
      if (this.attachedWaveform !== waveform) {
        this.attachedWaveform?.removeEventListener('click', this.onWaveformClickCapture, true);
        this.attachedWaveform?.querySelector('.ouwave-wf-overlay')?.remove();
        this.attachedWaveform = waveform;
        waveform.addEventListener('click', this.onWaveformClickCapture, true);
      }
      if (getComputedStyle(waveform).position === 'static') {
        waveform.style.position = 'relative';
      }
      let overlay = waveform.querySelector<HTMLElement>('.ouwave-wf-overlay');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'ouwave-wf-overlay';
        waveform.appendChild(overlay);
      }
      const pct =
        this.duration > 0 ? Math.max(0, Math.min(100, (params.currentTime / this.duration) * 100)) : 0;
      overlay.style.width = `${pct}%`;
    }
  }

  /** Finds the right-sidebar anchor directly above FANS (or below PLAYS/LIKES/REPOSTS stats) */
  private findSidebarLyricsAnchor(): { parent: HTMLElement; before: Element | null } | null {
    // 1. Find FANS / ФАНАТЫ section heading inside right sidebar (Light DOM + open Shadow DOM)
    const candidates = deepQueryAll<HTMLElement>(document, 'h2, h3, h4, span, div');
    for (const el of candidates) {
      if (el.children.length > 1) continue;
      const txt = el.textContent?.trim() ?? '';
      if (!/^(FANS|ФАНАТЫ)$/i.test(txt)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.left < window.innerWidth * 0.45) continue;

      // Walk up to the direct section block for FANS so we insert cleanly right above it
      let section: HTMLElement | null = el;
      for (let d = 0; d < 5 && section?.parentElement; d += 1) {
        const parentEl: HTMLElement = section.parentElement;
        if (parentEl.children.length >= 2 && parentEl.getBoundingClientRect().height > rect.height + 60) {
          return { parent: parentEl, before: section };
        }
        section = parentEl;
      }
      if (el.parentElement) return { parent: el.parentElement, before: el };
    }

    // 2. Fallback: classic .l-sidebar-right
    const sidebar = deepQueryAll<HTMLElement>(document, '.l-sidebar-right')[0];
    if (sidebar && sidebar.getBoundingClientRect().width > 0) {
      return { parent: sidebar, before: sidebar.firstElementChild };
    }

    return null;
  }

  /** Injects a prominent "Текст песни" button right above FANS in the track sidebar (floating pill fallback if closed Shadow/MFE) */
  syncTrackPageLyricsButton(show: boolean): void {
    this.ensureStyle();
    if (!show) {
      this.lyricsBtn?.remove();
      this.lyricsBtn = null;
      return;
    }

    const sidebarAnchor = this.findSidebarLyricsAnchor();

    if (!this.lyricsBtn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = 'Открыть текст песни / караоке (LRCLIB)';
      btn.setAttribute('aria-label', 'Текст песни');
      btn.innerHTML = `${LYRICS_SVG}<span>Текст песни</span>`;
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.handlers.onOpenLyrics();
      });
      this.lyricsBtn = btn;
    }

    if (sidebarAnchor) {
      this.lyricsBtn.className = 'ouwave-lyrics-sidebar-btn';
      if (
        this.lyricsBtn.parentElement !== sidebarAnchor.parent ||
        (sidebarAnchor.before && this.lyricsBtn.nextElementSibling !== sidebarAnchor.before)
      ) {
        if (sidebarAnchor.before && sidebarAnchor.before.parentElement === sidebarAnchor.parent) {
          sidebarAnchor.parent.insertBefore(this.lyricsBtn, sidebarAnchor.before);
        } else {
          sidebarAnchor.parent.prepend(this.lyricsBtn);
        }
      }
      return;
    }

    // Failsafe if sidebar lives inside an unreachable container: visible labeled floating pill
    this.lyricsBtn.className = 'ouwave-lyrics-circle floating';
    if (this.lyricsBtn.parentElement !== document.body) {
      (document.body ?? document.documentElement).appendChild(this.lyricsBtn);
    }
  }

  /** Injects circular Lyrics/Karaoke button into the bottom `.playControls__elements` bar when lyrics exist */
  syncBottomLyricsButton(show: boolean): void {
    this.ensureStyle();
    if (!show) {
      this.bottomLyricsBtn?.remove();
      this.bottomLyricsBtn = null;
      return;
    }

    const bar = document.querySelector<HTMLElement>('.playControls__elements');
    if (!bar) return;

    if (!this.bottomLyricsBtn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ouwave-lyrics-circle bottom';
      btn.title = 'Текст песни / Караоке (LRCLIB)';
      btn.setAttribute('aria-label', 'Текст песни');
      btn.innerHTML = LYRICS_SVG;
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.handlers.onOpenLyrics();
      });
      this.bottomLyricsBtn = btn;
    }

    if (this.bottomLyricsBtn.parentElement !== bar) {
      const soundBadge = bar.querySelector('.playControls__soundBadge');
      if (soundBadge?.nextSibling) {
        bar.insertBefore(this.bottomLyricsBtn, soundBadge.nextSibling);
      } else {
        bar.appendChild(this.bottomLyricsBtn);
      }
    }
  }

  release(): void {
    this.active = false;
    this.unbindHero();
  }

  private onHeroClickCapture = (ev: MouseEvent): void => {
    if (!this.active || !this.attachedHero) return;
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    const playBtn = this.findHeroPlayBtn(this.attachedHero);
    if (playBtn && (playBtn === target || playBtn.contains(target))) {
      ev.preventDefault();
      ev.stopPropagation();
      this.handlers.onTogglePlay();
      this.handlers.onInteraction(
        this.playing ? 'Пауза со страницы трека' : 'Пуск со страницы трека',
      );
      return;
    }

    if (target.closest('.sc-button-like')) {
      ev.preventDefault();
      ev.stopPropagation();
      this.handlers.onToggleLike();
      this.handlers.onInteraction('Лайк со страницы трека');
    }
  };

  private onWaveformClickCapture = (ev: MouseEvent): void => {
    if (!this.active || !this.attachedWaveform || this.duration <= 0) return;
    const rect = this.attachedWaveform.getBoundingClientRect();
    if (rect.width <= 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    this.handlers.onSeek(ratio * this.duration);
    this.handlers.onInteraction('Перемотка на волне трека');
  };
}

export function readTrackPageMeta(): { title: string; artist: string } | null {
  // 1. Classic selectors
  const classicTitle =
    document.querySelector('.fullListenHero .soundTitle__title span') ??
    document.querySelector('.fullListenHero .soundTitle__title') ??
    document.querySelector('#content h1.soundTitle__title');
  const classicArtist =
    document.querySelector('.fullListenHero .soundTitle__username') ??
    document.querySelector('.fullListenHero .soundTitle__usernameText');

  if (classicTitle?.textContent?.trim()) {
    return {
      title: classicTitle.textContent.trim(),
      artist: classicArtist?.textContent?.trim() ?? '',
    };
  }

  // 2. Redesigned SoundCloud track page (skip non-track routes)
  const parts = location.pathname.split('/').filter(Boolean);
  const nonTrackRoots = new Set([
    'discover',
    'feed',
    'you',
    'settings',
    'upload',
    'search',
    'charts',
    'messages',
    'notifications',
    'signin',
  ]);
  if (parts.length !== 2 || nonTrackRoots.has(parts[0]) || parts[1] === 'sets') {
    return null;
  }

  const h1 = deepQueryAll<HTMLElement>(document, '#content h1, h1')[0];
  const h1Title = h1?.textContent?.trim() ?? '';
  if (h1Title) {
    const artistLink = deepQueryAll<HTMLAnchorElement>(
      document,
      `a[href="/${parts[0]}"], a[href="https://soundcloud.com/${parts[0]}"]`,
    )[0];
    return {
      title: h1Title,
      artist: artistLink?.textContent?.trim() ?? parts[0],
    };
  }

  // 3. Bulletproof fallback from document.title (works even inside closed Shadow DOM!)
  // Examples: "вредно by madk1d | Listen online for free on SoundCloud", "Stream German Flow by biz | ..."
  const docTitle = document.title.replace(/^Stream\s+/i, '').split('|')[0].trim();
  const byMatch = docTitle.match(/^(.+?)\s+by\s+(.+)$/i);
  if (byMatch) {
    return {
      title: byMatch[1].trim(),
      artist: byMatch[2].trim(),
    };
  }

  return null;
}

export function readBottomPlayerMeta(): {
  title: string;
  artist: string;
  artworkUrl: string;
} | null {
  const titleLink = document.querySelector<HTMLElement>(
    '.playControls .playbackSoundBadge:not(.ouwave-badge) .playbackSoundBadge__titleLink',
  );
  const artistLink = document.querySelector<HTMLElement>(
    '.playControls .playbackSoundBadge:not(.ouwave-badge) .playbackSoundBadge__lightLink',
  );
  const title =
    titleLink?.getAttribute('title')?.trim() ||
    titleLink?.querySelector('span:last-child')?.textContent?.trim() ||
    titleLink?.textContent?.trim() ||
    '';
  if (!title) return null;

  const artSpan = document.querySelector<HTMLElement>(
    '.playControls .playbackSoundBadge:not(.ouwave-badge) .playbackSoundBadge__avatar .sc-artwork',
  );
  const bgMatch = artSpan?.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
  return {
    title,
    artist: artistLink?.getAttribute('title')?.trim() || artistLink?.textContent?.trim() || '',
    artworkUrl: bgMatch ? bgMatch[1] : '',
  };
}
