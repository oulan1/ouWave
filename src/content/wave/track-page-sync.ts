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

  /** Finds the track-page circular action button row (classic OR redesigned [Like][Comment][↑][🔗][🔁][+][↓][...]) */
  private findTrackActionsRow(): HTMLElement | null {
    const pickVisible = (els: NodeListOf<HTMLElement> | HTMLElement[]): HTMLElement | null => {
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return el;
      }
      return null;
    };

    // 1. Classic SoundCloud action group
    const classic = pickVisible(
      document.querySelectorAll<HTMLElement>(
        '.listenEngagement__actions .sc-button-group, .soundActions.listenEngagement__actions .sc-button-group, .listenEngagement .soundActions .sc-button-group',
      ),
    );
    if (classic) return classic;

    // 2. Redesigned track page: locate the comment input inside #content and grab the horizontal button row beside it!
    const commentInput = pickVisible(
      document.querySelectorAll<HTMLElement>(
        '#content input[placeholder*="comment" i], #content input[placeholder*="комментар" i], #content textarea[placeholder*="comment" i], #content textarea[placeholder*="комментар" i]',
      ),
    );
    if (commentInput) {
      let cur: HTMLElement | null = commentInput.parentElement;
      for (let d = 0; cur && d < 6 && cur.id !== 'content'; d += 1) {
        const btns = cur.querySelectorAll<HTMLElement>('button');
        const circularBtns = Array.from(btns).filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width >= 26 && r.width <= 46 && Math.abs(r.width - r.height) <= 8;
        });
        if (circularBtns.length >= 3) {
          // Place directly into the parent holding the circular buttons (next to `...`!)
          const lastBtn = circularBtns[circularBtns.length - 1];
          return lastBtn.parentElement ?? cur;
        }
        cur = cur.parentElement;
      }
    }

    // 3. Fallback by More / Share button anywhere inside hero
    const moreOrShare = pickVisible(
      document.querySelectorAll<HTMLElement>(
        '#content button.sc-button-more, #content button[aria-label*="More" i], #content button[aria-label*="Ещё" i], #content button[title*="More" i], #content button[title*="Ещё" i], #content button.sc-button-share, #content button[aria-label*="Share" i], #content button[aria-label*="Поделиться" i]',
      ),
    );
    return moreOrShare?.parentElement ?? null;
  }

  /** Injects circular Lyrics/Karaoke button into the track page action bar when lyrics exist */
  syncTrackPageLyricsButton(show: boolean): void {
    this.ensureStyle();
    if (!show) {
      this.lyricsBtn?.remove();
      this.lyricsBtn = null;
      return;
    }

    const actionsBar = this.findTrackActionsRow();
    if (!actionsBar) return;

    if (!this.lyricsBtn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ouwave-lyrics-circle';
      btn.title = 'Текст песни / Караоке (LRCLIB)';
      btn.setAttribute('aria-label', 'Текст песни');
      btn.innerHTML = LYRICS_SVG;
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.handlers.onOpenLyrics();
      });
      this.lyricsBtn = btn;
    }

    if (this.lyricsBtn.parentElement !== actionsBar) {
      // Match sibling circular button height/width if present
      const siblingBtn = Array.from(actionsBar.querySelectorAll<HTMLElement>('button')).find((b) => {
        const r = b.getBoundingClientRect();
        return b !== this.lyricsBtn && r.width >= 26 && r.width <= 46 && Math.abs(r.width - r.height) <= 8;
      });
      if (siblingBtn) {
        const r = siblingBtn.getBoundingClientRect();
        const sz = `${Math.round(r.height)}px`;
        this.lyricsBtn.style.width = sz;
        this.lyricsBtn.style.height = sz;
      }
      actionsBar.appendChild(this.lyricsBtn);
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

  const h1 = document.querySelector<HTMLElement>('#content h1');
  const title = h1?.textContent?.trim() ?? '';
  if (!title) return null;

  const artistLink = document.querySelector<HTMLAnchorElement>(
    `#content a[href="/${parts[0]}"], #content a[href="https://soundcloud.com/${parts[0]}"]`,
  );
  return {
    title,
    artist: artistLink?.textContent?.trim() ?? parts[0],
  };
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
