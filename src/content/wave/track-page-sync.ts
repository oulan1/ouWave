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
    return decodeURIComponent(new URL(url, location.origin).pathname)
      .replace(/^\/n(?=\/)/, '')
      .replace(/\/+$/, '')
      .toLowerCase();
  } catch {
    return '';
  }
}

export interface TrackPageHandlers {
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onToggleLike: () => void;
  onOpenLyrics: () => void;
  onTogglePip?: () => void;
  onInteraction: (label: string) => void;
}

const LYRICS_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 11h12M4 16h8"/><circle cx="18" cy="16" r="2.2" fill="currentColor" stroke="none"/></svg>`;
const PIP_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><rect x="11" y="11" width="9" height="7" rx="1" fill="currentColor" stroke="none"/></svg>`;
const TIME_LEAF_RE = /^\d{1,2}:\d{2}$/;

const TRACK_SYNC_CSS = `
  .ouwave-lyrics-sidebar-btn {
    width: 100%;
    height: 40px;
    margin: 2px 0;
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
    background: rgba(255, 85, 0, 0.24);
    border-color: #ff5500;
    color: #ffffff;
    transform: translateY(-1px);
  }
  html.mui-theme-light .ouwave-lyrics-sidebar-btn,
  body.theme-light .ouwave-lyrics-sidebar-btn {
    background: rgba(255, 85, 0, 0.08);
    color: #e64d00;
  }
  html.mui-theme-light .ouwave-lyrics-sidebar-btn:hover,
  body.theme-light .ouwave-lyrics-sidebar-btn:hover {
    background: #ff5500;
    color: #ffffff;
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
    transition: background-color 0.14s ease, transform 0.12s ease, border-color 0.14s ease;
  }
  .ouwave-lyrics-circle.bottom {
    width: 28px;
    height: 28px;
    margin: 0 6px;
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
  .ouwave-hero-play-active {
    background-color: #ff5500 !important;
    border-color: #ff5500 !important;
    color: #ffffff !important;
    box-shadow: 0 0 0 3px rgba(255, 85, 0, 0.35), 0 0 14px rgba(255, 85, 0, 0.45) !important;
  }
`;

/**
 * SoundCloud's redesigned track page runs inside a SAME-ORIGIN iframe:
 *   iframe.webiIframeV2Layout.webiIframe[src^="https://soundcloud.com/n/"]
 * Returns its live `contentDocument` when accessible, or null.
 */
function getWebiTrackDoc(): Document | null {
  try {
    const iframe = document.querySelector<HTMLIFrameElement>(
      'iframe.webiIframeV2Layout, iframe.webiIframe',
    );
    if (!iframe) return null;
    const doc = iframe.contentDocument;
    if (!doc || !doc.body) return null;
    // Ensure iframe actually displays a track page (not /n/pages/standby)
    const loc = doc.location?.pathname ?? '';
    if (loc.includes('/pages/standby')) return null;
    return doc;
  } catch {
    return null;
  }
}

function getActiveTrackDocuments(): Document[] {
  const docs: Document[] = [];
  const webi = getWebiTrackDoc();
  if (webi) docs.push(webi);
  docs.push(document);
  return docs;
}

function ensureStyleInDoc(doc: Document): void {
  if (doc.getElementById('ouwave-track-sync-style')) return;
  const style = doc.createElement('style');
  style.id = 'ouwave-track-sync-style';
  style.textContent = TRACK_SYNC_CSS;
  (doc.head || doc.documentElement).appendChild(style);
}

/**
 * Syncs classic SoundCloud track pages AND the new same-origin webiIframe track pages
 * (Play/Pause, Like, elapsed time, orange waveform overlay + playhead, seek, AND
 * prominent "Текст песни" button placed directly above Fans in aside[aria-label="Track sidebar"]!).
 */
export class TrackPageSync {
  private handlers: TrackPageHandlers;
  private active = false;
  private duration = 0;
  private playing = false;
  private attachedHero: HTMLElement | null = null;
  private attachedWaveform: HTMLElement | null = null;
  private attachedCanvas: HTMLElement | null = null;
  private syncedTimeEl: HTMLElement | null = null;
  private origTimeText = '0:00';
  private lyricsBtn: HTMLButtonElement | null = null;
  private bottomLyricsBtn: HTMLButtonElement | null = null;
  private bottomPipBtn: HTMLButtonElement | null = null;

  constructor(handlers: TrackPageHandlers) {
    this.handlers = handlers;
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
      this.attachedCanvas = null;
    }
  }

  isViewingTrack(track: ScTrack | null): boolean {
    if (!track) return false;
    const currentPath = normPath(location.pathname);
    const trackPath = normPath(track.permalink_url);
    if (currentPath && trackPath && currentPath === trackPath) return true;
    const pageMeta = readTrackPageMeta();
    if (pageMeta && track.title) {
      const sameTitle =
        pageMeta.title.trim().toLowerCase() === track.title.trim().toLowerCase();
      if (sameTitle) {
        const pageArtist = pageMeta.artist.trim().toLowerCase();
        const trackArtist = (track.user?.username ?? '').trim().toLowerCase();
        if (!pageArtist || !trackArtist || pageArtist === trackArtist) return true;
      }
    }
    return false;
  }

  private findHeroElement(): { doc: Document; hero: HTMLElement } | null {
    // 1. Same-origin webiIframe track page — pick the header section with the widest visible waveform
    const webi = getWebiTrackDoc();
    if (webi) {
      const headers = webi.querySelectorAll<HTMLElement>('section[aria-label="Track header"]');
      let bestSec: HTMLElement | null = null;
      let bestScore = 0;
      for (const sec of headers) {
        const sr = sec.getBoundingClientRect();
        if (sr.height < 80 || sr.width < 200) continue;
        const wf = this.findWaveformEl(sec);
        const score = wf ? wf.target.getBoundingClientRect().width + 1000 : sr.height;
        if (score > bestScore) {
          bestScore = score;
          bestSec = sec;
        }
      }
      if (bestSec) return { doc: webi, hero: bestSec };
      const main = webi.querySelector<HTMLElement>('main#main, main');
      if (main) return { doc: webi, hero: main };
    }

    // 2. Classic outer SoundCloud track page
    const classic = document.querySelector<HTMLElement>(
      '.fullListenHero, .soundHeader, #content .sound__hero',
    );
    if (classic) return { doc: document, hero: classic };

    return null;
  }

  private findElapsedTimeEl(doc: Document, hero: HTMLElement): HTMLElement | null {
    // 1. Verified exact webiIframe selector (from live DevTools!)
    const ariaElapsed = hero.querySelector<HTMLElement>('[aria-label^="Elapsed time"]');
    if (ariaElapsed) return ariaElapsed;

    const classic = hero.querySelector<HTMLElement>(
      '.waveform__timePassed, .waveformTime__passed',
    );
    if (classic) return (classic.querySelector('span:last-child') as HTMLElement | null) ?? classic;

    const timeLeaves: HTMLElement[] = [];
    const walker = doc.createTreeWalker(hero, NodeFilter.SHOW_ELEMENT);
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
    timeLeaves.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    return timeLeaves[0];
  }

  private findWaveformEl(hero: HTMLElement): { container: HTMLElement; target: HTMLElement } | null {
    // 1. Verified exact webiIframe native SVG waveform slider!
    const ariaSlider = hero.querySelector<HTMLElement>('[role="slider"][aria-label="waveform"]');
    if (ariaSlider) {
      const rect = ariaSlider.getBoundingClientRect();
      if (rect.width >= 160 && rect.height >= 20) {
        return { container: ariaSlider, target: ariaSlider };
      }
    }

    // 2. Widest visible <svg> waveform
    let bestSvg: HTMLElement | null = null;
    let bestSvgW = 0;
    for (const s of hero.querySelectorAll('svg')) {
      const rect = s.getBoundingClientRect();
      if (rect.width >= 200 && rect.height >= 28 && rect.height <= 220 && rect.width > bestSvgW) {
        bestSvg = s as unknown as HTMLElement;
        bestSvgW = rect.width;
      }
    }
    if (bestSvg && bestSvg.parentElement) {
      return { container: bestSvg.parentElement, target: bestSvg };
    }

    // 3. Widest visible <canvas> waveform
    let bestCanvas: HTMLCanvasElement | null = null;
    let bestW = 0;
    for (const c of hero.querySelectorAll('canvas')) {
      const rect = c.getBoundingClientRect();
      if (rect.width >= 160 && rect.height >= 20 && rect.width > bestW) {
        bestCanvas = c;
        bestW = rect.width;
      }
    }
    if (bestCanvas && bestCanvas.parentElement) {
      return { container: bestCanvas.parentElement, target: bestCanvas };
    }

    // 4. Classic SC selectors
    const fallback = hero.querySelector<HTMLElement>(
      '.waveform__scene, .waveform, [role="slider"][aria-valuemax]',
    );
    if (fallback) {
      const rect = fallback.getBoundingClientRect();
      if (rect.width >= 160 && rect.height >= 20) {
        return { container: fallback, target: fallback };
      }
    }

    return null;
  }

  private findHeroPlayBtn(hero: HTMLElement): HTMLElement | null {
    const classic = hero.querySelector<HTMLElement>('.sc-button-play, .playButton');
    if (classic) return classic;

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
    matchByTitle?: boolean;
    active: boolean;
    playing: boolean;
    liked: boolean;
    currentTime: number;
    duration: number;
  }): void {
    this.playing = params.playing;
    this.duration = params.duration > 0 ? params.duration : (params.track?.duration ?? 0) / 1000;

    const matchesPage =
      params.active && (params.matchByTitle ? true : this.isViewingTrack(params.track));
    this.active = matchesPage;

    if (!matchesPage || !params.track) {
      this.unbindHero();
      return;
    }

    const found = this.findHeroElement();
    if (!found) return;
    const { doc, hero } = found;
    ensureStyleInDoc(doc);

    if (this.attachedHero !== hero) {
      this.unbindHero();
      this.attachedHero = hero;
      hero.addEventListener('click', this.onHeroClickCapture, true);
    }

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

    const likeBtn = doc.querySelector<HTMLElement>(
      '.listenEngagement .sc-button-like, .fullListenHero .sc-button-like',
    );
    if (likeBtn) {
      likeBtn.classList.toggle('sc-button-selected', params.liked);
    }

    // Retry/heal broken empty track cover box inside webiIframe or classic track page
    this.healTrackPageArtwork(doc, params.track);

    const timeEl = this.findElapsedTimeEl(doc, hero);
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

    const wf = this.findWaveformEl(hero);
    if (wf) {
      const { container: waveform, target: targetEl } = wf;
      if (this.attachedWaveform !== waveform) {
        this.attachedWaveform?.removeEventListener('click', this.onWaveformClickCapture, true);
        this.attachedWaveform?.querySelector('.ouwave-wf-overlay')?.remove();
        this.attachedWaveform = waveform;
        waveform.addEventListener('click', this.onWaveformClickCapture, true);
      }
      this.attachedCanvas = targetEl;
      waveform.querySelector('.ouwave-wf-overlay')?.remove();

      // Drive SoundCloud's OWN native SVG clipPath bars & 1px hairline playhead directly!
      const ratio =
        this.duration > 0 ? Math.max(0, Math.min(1, params.currentTime / this.duration)) : 0;
      const pct = ratio * 100;

      const svg =
        targetEl.tagName.toLowerCase() === 'svg'
          ? (targetEl as unknown as SVGSVGElement)
          : waveform.querySelector<SVGSVGElement>('svg');
      if (svg) {
        const vb = (svg.getAttribute('viewBox') ?? '').trim().split(/\s+/).map(Number);
        const vbW = vb.length === 4 && vb[2] > 0 ? vb[2] : 784;
        const splitX = vbW * ratio;
        const playedRect = svg.querySelector<SVGRectElement>(
          'clipPath[id^="waveform-progress-"][id$="-played"] rect',
        );
        const unplayedRect = svg.querySelector<SVGRectElement>(
          'clipPath[id^="waveform-progress-"][id$="-unplayed"] rect',
        );
        if (playedRect) {
          playedRect.setAttribute('x', '0');
          playedRect.setAttribute('width', splitX.toFixed(2));
        }
        if (unplayedRect) {
          unplayedRect.setAttribute('x', splitX.toFixed(2));
          unplayedRect.setAttribute('width', Math.max(0, vbW - splitX).toFixed(2));
        }
      }

      // Sync SC's native 1px vertical playhead hairline inside the waveform box
      const wfBox = waveform.parentElement ?? hero;
      for (const el of wfBox.querySelectorAll<HTMLElement>('div[role="presentation"]')) {
        if (el.style.width === '1px' && el.style.height === '100%') {
          el.style.left = `${pct.toFixed(4)}%`;
        }
      }

      // Sync ARIA slider values & MUI slider overlay (if present)
      if (targetEl.getAttribute('role') === 'slider') {
        targetEl.setAttribute('aria-valuenow', String(Math.round(params.currentTime * 1000)));
        targetEl.setAttribute('aria-valuetext', fmtTime(params.currentTime));
      }
      const muiTrack = wfBox.querySelector<HTMLElement>('.MuiSlider-track');
      const muiThumb = wfBox.querySelector<HTMLElement>('.MuiSlider-thumb');
      if (muiTrack) muiTrack.style.width = `${pct.toFixed(3)}%`;
      if (muiThumb) muiThumb.style.left = `${pct.toFixed(3)}%`;
    }
  }

  /**
   * Finds the exact sidebar slot directly above Fans in:
   *  1) webiIframe's `aside[aria-label="Track sidebar"]` (verified live from DevTools!)
   *  2) classic `.l-sidebar-right`
   */
  private findSidebarLyricsAnchor(): {
    doc: Document;
    parent: HTMLElement;
    before: Element | null;
  } | null {
    for (const doc of getActiveTrackDocuments()) {
      // 1. Verified exact selector inside SoundCloud's webiIframeV2Layout!
      const aside = doc.querySelector<HTMLElement>('aside[aria-label="Track sidebar"]');
      if (aside) {
        // Find direct child div of <aside> containing the "Fans" / "Фанаты" heading
        const headings = aside.querySelectorAll<HTMLElement>('h2, h3, h4, h5');
        for (const h of headings) {
          const txt = h.textContent?.trim() ?? '';
          if (!/^(Fans|Фанаты)$/i.test(txt)) continue;
          let direct: HTMLElement | null = h;
          while (direct && direct.parentElement && direct.parentElement !== aside) {
            direct = direct.parentElement;
          }
          if (direct && direct.parentElement === aside) {
            return { doc, parent: aside, before: direct };
          }
        }
        // Fallback: after the first child (artist card + stats)
        const second = aside.children[1] ?? null;
        return { doc, parent: aside, before: second };
      }

      // 2. Classic SoundCloud right sidebar
      const sidebar = doc.querySelector<HTMLElement>('.l-sidebar-right');
      if (sidebar && sidebar.getBoundingClientRect().width > 0) {
        return { doc, parent: sidebar, before: sidebar.firstElementChild };
      }
    }
    return null;
  }

  private createLyricsButton(targetDoc: Document): HTMLButtonElement {
    const btn = targetDoc.createElement('button');
    btn.type = 'button';
    btn.title = 'Открыть текст песни / караоке (LRCLIB)';
    btn.setAttribute('aria-label', 'Текст песни');
    btn.innerHTML = `${LYRICS_SVG}<span>Текст песни</span>`;
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.handlers.onOpenLyrics();
    });
    return btn;
  }

  /** Injects prominent "Текст песни" button right above Fans inside webiIframe's sidebar (or floating fallback) */
  syncTrackPageLyricsButton(show: boolean): void {
    if (!show) {
      this.lyricsBtn?.remove();
      this.lyricsBtn = null;
      return;
    }

    const anchor = this.findSidebarLyricsAnchor();
    const targetDoc = anchor?.doc ?? document;
    ensureStyleInDoc(targetDoc);

    // Re-create button if ownerDocument changed (outer document <-> webiIframe contentDocument)
    if (!this.lyricsBtn || this.lyricsBtn.ownerDocument !== targetDoc) {
      this.lyricsBtn?.remove();
      this.lyricsBtn = this.createLyricsButton(targetDoc);
    }

    if (anchor) {
      this.lyricsBtn.className = 'ouwave-lyrics-sidebar-btn';
      if (
        this.lyricsBtn.parentElement !== anchor.parent ||
        (anchor.before && this.lyricsBtn.nextElementSibling !== anchor.before)
      ) {
        if (anchor.before && anchor.before.parentElement === anchor.parent) {
          anchor.parent.insertBefore(this.lyricsBtn, anchor.before);
        } else {
          anchor.parent.appendChild(this.lyricsBtn);
        }
      }
      return;
    }

    ensureStyleInDoc(document);
    this.lyricsBtn.className = 'ouwave-lyrics-circle floating';
    if (this.lyricsBtn.parentElement !== document.body) {
      (document.body ?? document.documentElement).appendChild(this.lyricsBtn);
    }
  }

  /** Injects circular Lyrics/Karaoke button into the bottom `.playControls__elements` bar */
  syncBottomLyricsButton(show: boolean): void {
    ensureStyleInDoc(document);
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

  /** Injects compact PiP mini-player button into the bottom `.playControls__elements` bar */
  syncBottomPipButton(show: boolean): void {
    if (!this.handlers.onTogglePip) return;
    ensureStyleInDoc(document);
    if (!show) {
      this.bottomPipBtn?.remove();
      this.bottomPipBtn = null;
      return;
    }

    const bar = document.querySelector<HTMLElement>('.playControls__elements');
    if (!bar) return;

    if (!this.bottomPipBtn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ouwave-lyrics-circle bottom';
      btn.title = 'Картинка-в-картинке (поверх всех окон)';
      btn.setAttribute('aria-label', 'Картинка-в-картинке');
      btn.innerHTML = PIP_SVG;
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.handlers.onTogglePip?.();
      });
      this.bottomPipBtn = btn;
    }

    if (this.bottomPipBtn.parentElement !== bar) {
      const anchor = this.bottomLyricsBtn?.nextSibling ?? bar.querySelector('.playControls__soundBadge')?.nextSibling;
      if (anchor) bar.insertBefore(this.bottomPipBtn, anchor);
      else bar.appendChild(this.bottomPipBtn);
    }
  }

  private healTrackPageArtwork(doc: Document, track: ScTrack): void {
    const fallbackUrl = track.artwork_url || '';
    if (!fallbackUrl) return;
    const imgs = doc.querySelectorAll<HTMLImageElement>(
      'section[aria-label="Track header"] img, .fullListenHero__artwork img, .listenArtworkWrapper img',
    );
    for (const img of imgs) {
      const rect = img.getBoundingClientRect();
      if (rect.width < 80 || rect.height < 80) continue;
      if (img.dataset.owArtRetryBound !== '1') {
        img.dataset.owArtRetryBound = '1';
        img.addEventListener('error', () => {
          if (img.dataset.owArtHealed === '1') return;
          img.dataset.owArtHealed = '1';
          const orig = img.getAttribute('src') || fallbackUrl;
          window.setTimeout(() => {
            if (!img.isConnected) return;
            img.src = orig === fallbackUrl ? fallbackUrl : fallbackUrl;
          }, 480);
        });
      }
      if (img.complete && img.naturalWidth === 0 && img.dataset.owArtHealed !== '1') {
        img.dataset.owArtHealed = '1';
        img.src = fallbackUrl;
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
    const ref = this.attachedCanvas ?? this.attachedWaveform;
    if (!this.active || !ref || this.duration <= 0) return;
    const rect = ref.getBoundingClientRect();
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

  // 2. Check inside same-origin webiIframe track page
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

  const webi = getWebiTrackDoc();
  if (webi) {
    const h1 = webi.querySelector<HTMLElement>('h1');
    const title = h1?.textContent?.trim() ?? '';
    if (title) {
      const artistLink = webi.querySelector<HTMLAnchorElement>(
        `a[href*="/${parts[0]}"]`,
      );
      return {
        title,
        artist: artistLink?.textContent?.trim() ?? parts[0],
      };
    }
  }

  // 3. Fallback from document.title (e.g., "вредно by madk1d | Listen online...")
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

function upgradeCoverUrl(raw: string): string {
  if (!raw) return '';
  return raw
    .replace('-t50x50.', '-t200x200.')
    .replace('-large.', '-t200x200.')
    .replace('-t120x120.', '-t200x200.');
}

function extractArtworkFromRoot(root: ParentNode | null): string {
  if (!root) return '';
  const imgs = root.querySelectorAll<HTMLImageElement>('img');
  let bestUrl = '';
  let bestArea = 0;
  for (const img of imgs) {
    const src = img.currentSrc || img.src || '';
    if (!src || !src.includes('sndcdn.com')) continue;
    const r = img.getBoundingClientRect();
    const area = r.width * r.height;
    if (area >= bestArea && Math.abs(r.width - r.height) <= Math.max(24, r.width * 0.25)) {
      bestArea = area;
      bestUrl = src;
    }
  }
  if (bestUrl) return upgradeCoverUrl(bestUrl);

  const styled = root.querySelectorAll<HTMLElement>('.sc-artwork, [style*="background-image"]');
  for (const el of styled) {
    const bg = el.style.backgroundImage || getComputedStyle(el).backgroundImage || '';
    const m = bg.match(/url\(["']?([^"')]+)["']?\)/);
    if (m && m[1] && m[1].includes('sndcdn.com')) {
      return upgradeCoverUrl(m[1]);
    }
  }
  return '';
}

export function readTrackPageArtwork(): string {
  const webi = getWebiTrackDoc();
  if (webi) {
    const fromWebi = extractArtworkFromRoot(
      webi.querySelector('section[aria-label="Track header"]') ?? webi.body,
    );
    if (fromWebi) return fromWebi;
    const ogWebi = webi.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content;
    if (ogWebi) return upgradeCoverUrl(ogWebi);
  }
  const fromClassic = extractArtworkFromRoot(
    document.querySelector('.fullListenHero, .soundHeader') ?? null,
  );
  if (fromClassic) return fromClassic;
  const ogOuter = document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content;
  return ogOuter ? upgradeCoverUrl(ogOuter) : '';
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

  const avatarRoot = document.querySelector<HTMLElement>(
    '.playControls .playbackSoundBadge:not(.ouwave-badge) .playbackSoundBadge__avatar',
  );
  const artworkUrl = extractArtworkFromRoot(avatarRoot) || readTrackPageArtwork();

  return {
    title,
    artist: artistLink?.getAttribute('title')?.trim() || artistLink?.textContent?.trim() || '',
    artworkUrl,
  };
}
