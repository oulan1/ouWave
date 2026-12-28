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
    return new URL(url, location.origin).pathname.replace(/\/+$/, '');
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

const LYRICS_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 11h12M4 16h8"/><circle cx="18" cy="16" r="2.2" fill="currentColor" stroke="none"/></svg>`;

/**
 * Syncs SoundCloud's track detail hero page when the user visits the currently playing
 * «Моя волна» track (play/pause icon, elapsed time, orange waveform overlay + playhead, seek, like).
 * Also injects a subtle circular Karaoke/Lyrics button into the action bar when lyrics are found!
 */
export class TrackPageSync {
  private handlers: TrackPageHandlers;
  private active = false;
  private duration = 0;
  private playing = false;
  private attachedHero: HTMLElement | null = null;
  private attachedWaveform: HTMLElement | null = null;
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
        width: 32px;
        height: 32px;
        border-radius: 9999px;
        border: 1px solid rgba(255, 85, 0, 0.55);
        background: rgba(255, 85, 0, 0.12);
        color: #ff5500;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        margin: 0 4px;
        flex-shrink: 0;
        transition: background-color 0.14s ease, transform 0.12s ease, border-color 0.14s ease;
      }
      .ouwave-lyrics-circle:hover {
        background: rgba(255, 85, 0, 0.24);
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
      .ouwave-hero-playing .playButton,
      .ouwave-hero-playing .sc-button-play {
        background-color: #ff5500 !important;
        border-color: #ff5500 !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  private unbindHero(): void {
    if (this.attachedHero) {
      this.attachedHero.removeEventListener('click', this.onHeroClickCapture, true);
      this.attachedHero.classList.remove('ouwave-hero-playing');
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
    const currentPath = location.pathname.replace(/\/+$/, '');
    const trackPath = normPath(track.permalink_url);
    return Boolean(currentPath && trackPath && currentPath === trackPath);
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

    const hero = document.querySelector<HTMLElement>(
      '.fullListenHero, .soundHeader, .listenEngagement, #content .sound__hero',
    );
    if (!hero) return;

    if (this.attachedHero !== hero) {
      this.unbindHero();
      this.attachedHero = hero;
      hero.addEventListener('click', this.onHeroClickCapture, true);
    }

    hero.classList.toggle('ouwave-hero-playing', params.playing);

    // Sync Play/Pause button on track page hero
    const playBtns = hero.querySelectorAll<HTMLElement>(
      '.sc-button-play, .playButton',
    );
    playBtns.forEach((btn) => {
      btn.classList.toggle('sc-button-pause', params.playing);
      btn.classList.toggle('playing', params.playing);
      btn.setAttribute('aria-label', params.playing ? 'Пауза (Моя волна)' : 'Воспроизвести (Моя волна)');
      btn.setAttribute('title', params.playing ? 'Пауза (Моя волна)' : 'Воспроизвести (Моя волна)');
      // Flip classic triangle / pause icon visually if text-based
      if (btn.textContent?.trim() === 'Play' && params.playing) btn.textContent = 'Pause';
      else if (btn.textContent?.trim() === 'Pause' && !params.playing) btn.textContent = 'Play';
    });

    // Sync hero like button
    const likeBtn = document.querySelector<HTMLElement>(
      '.listenEngagement .sc-button-like, .fullListenHero .sc-button-like',
    );
    if (likeBtn) {
      likeBtn.classList.toggle('sc-button-selected', params.liked);
    }

    // Sync elapsed time label near waveform
    const passed =
      hero.querySelector<HTMLElement>('.waveform__timePassed, .waveformTime__passed') ??
      document.querySelector<HTMLElement>('.fullListenHero .waveform__timePassed, .playbackTimeline__timePassed');
    if (passed) {
      const target = passed.querySelector('span:last-child') ?? passed;
      const formatted = fmtTime(params.currentTime);
      if (target.textContent !== formatted) target.textContent = formatted;
    }

    // Sync orange waveform progress overlay & playhead
    const waveform =
      hero.querySelector<HTMLElement>('.waveform__scene, .waveform') ??
      document.querySelector<HTMLElement>('.fullListenHero .waveform__scene, .fullListenHero .waveform');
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
      const pct = this.duration > 0 ? Math.max(0, Math.min(100, (params.currentTime / this.duration) * 100)) : 0;
      overlay.style.width = `${pct}%`;
    }
  }

  /** Injects circular Lyrics/Karaoke button into the track page action bar (supports classic AND new SC track hero!) */
  syncTrackPageLyricsButton(show: boolean): void {
    this.ensureStyle();
    if (!show) {
      this.lyricsBtn?.remove();
      this.lyricsBtn = null;
      return;
    }

    const pickVisible = (els: NodeListOf<HTMLElement>): HTMLElement | null => {
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return el;
      }
      return els[0] ?? null;
    };

    // 1. Classic SoundCloud action group (verified live: .soundActions.listenEngagement__actions > .sc-button-group)
    let actionsBar = pickVisible(
      document.querySelectorAll<HTMLElement>(
        '.listenEngagement__actions .sc-button-group, .soundActions.listenEngagement__actions .sc-button-group, .listenEngagement .soundActions .sc-button-group, .soundActions .sc-button-group',
      ),
    );

    // 2. Fallback: find visible Share / Copy / More button on the track hero and use its parent row
    if (!actionsBar) {
      const moreOrShare = pickVisible(
        document.querySelectorAll<HTMLElement>(
          '#content button.sc-button-more, #content button[aria-label="More"], #content button[aria-label="Ещё"], #content button[title="More"], #content button[title="Ещё"], #content button.sc-button-share, #content button[aria-label="Share"], #content button[aria-label="Поделиться"], #content button[aria-label="Add to playlist"], #content button[aria-label="Добавить в плейлист"]',
        ),
      );
      if (moreOrShare?.parentElement) {
        actionsBar = moreOrShare.parentElement;
      }
    }

    // 3. Last resort: append directly to .soundActions / .listenEngagement__actions
    if (!actionsBar) {
      actionsBar = pickVisible(
        document.querySelectorAll<HTMLElement>('.listenEngagement__actions, .soundActions'),
      );
    }

    if (!actionsBar) return;

    if (!this.lyricsBtn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ouwave-lyrics-circle';
      btn.title = 'Текст песни / Караоке (LRCLIB)';
      btn.setAttribute('aria-label', 'Текст песни');
      btn.style.verticalAlign = 'middle';
      btn.style.alignSelf = 'center';
      btn.innerHTML = LYRICS_SVG;
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.handlers.onOpenLyrics();
      });
      this.lyricsBtn = btn;
    }

    if (this.lyricsBtn.parentElement !== actionsBar) {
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
    if (!this.active) return;
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    if (target.closest('.sc-button-play, .playButton')) {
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

  // 2. Redesigned SoundCloud track page (skip non-track routes like /discover, /feed, /settings, /you, /upload)
  const parts = location.pathname.split('/').filter(Boolean);
  const nonTrackRoots = new Set(['discover', 'feed', 'you', 'settings', 'upload', 'search', 'charts', 'messages', 'notifications', 'signin']);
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
