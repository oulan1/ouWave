import { captureArtworkToCache } from '../../shared/artwork-cache';
import { findExternalArtwork } from '../../shared/artwork-fallback';
import type { ScTrack } from '../../shared/types';

export interface BottomPlayerState {
  track: ScTrack | null;
  playing: boolean;
  liked: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
}

export interface BottomPlayerHandlers {
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onToggleLike: () => void;
  onVolume: (v: number) => void;
  onToggleMute: () => void;
  onInteraction: (actionLabel: string) => void;
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function readSoundCloudVolume(): number {
  try {
    // 1. Live SoundCloud volume slider aria attribute
    const slider = document.querySelector<HTMLElement>(
      '.playControls .volume__sliderWrapper[aria-valuenow], .playControls .volume[aria-valuenow]',
    );
    if (slider) {
      const raw = Number.parseFloat(slider.getAttribute('aria-valuenow') ?? '');
      if (Number.isFinite(raw) && raw >= 0) {
        return Math.max(0, Math.min(1, raw > 1 ? raw / 100 : raw));
      }
    }

    // 2. Native <audio> element volume
    const nativeAudio = document.querySelector<HTMLAudioElement>(
      'audio:not([data-ouwave-player="true"])',
    );
    if (nativeAudio && Number.isFinite(nativeAudio.volume)) {
      return Math.max(0, Math.min(1, nativeAudio.volume));
    }

    // 3. SoundCloud localStorage player state
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.includes('player') || key.includes('volume')) {
        const val = localStorage.getItem(key);
        if (!val) continue;
        try {
          const parsed = JSON.parse(val) as Record<string, unknown>;
          const v = parsed.volume;
          if (typeof v === 'number' && Number.isFinite(v)) {
            return Math.max(0, Math.min(1, v > 1 ? v / 100 : v));
          }
        } catch {
          const num = Number.parseFloat(val);
          if (Number.isFinite(num) && num >= 0 && num <= 1) return num;
        }
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 0.7;
}

/**
 * Mirrors the active «Моя волна» track inside SoundCloud's bottom `.playControls` bar
 * WITHOUT mutating SoundCloud's own React/Backbone badge DOM nodes (renders a clean
 * sibling badge and hides the native badge via CSS while Wave owns the bar), so handing
 * back control to native SC playback is 100% lossless with zero stale track/artwork bugs.
 */
export class BottomPlayerSync {
  private active = false;
  private handlers: BottomPlayerHandlers;
  private state: BottomPlayerState | null = null;
  private attachedRoot: HTMLElement | null = null;
  private waveBadgeEl: HTMLElement | null = null;
  private waveTimelineEl: HTMLElement | null = null;
  private draggingTimeline = false;
  private draggingVolume = false;
  private styleInjected = false;
  private volHoverBound = new WeakSet<HTMLElement>();

  constructor(handlers: BottomPlayerHandlers) {
    this.handlers = handlers;
  }

  private ensureStyle(): void {
    if (this.styleInjected || document.getElementById('ouwave-bottom-sync-style')) return;
    this.styleInjected = true;
    const style = document.createElement('style');
    style.id = 'ouwave-bottom-sync-style';
    style.textContent = `
      .playControls[data-ouwave-wave-bar='true'] .playControls__soundBadge > :not(.ouwave-badge),
      .playControls[data-ouwave-wave-bar='true'] .playControls__timeline > :not(.ouwave-timeline) {
        display: none !important;
      }
      .playControls[data-ouwave-wave-bar='true'] .playControls__timeline {
        display: flex !important;
        align-items: center !important;
        flex: 1 1 auto !important;
        min-width: 180px !important;
        visibility: visible !important;
      }
      .playControls[data-ouwave-wave-bar='true'] .playControl {
        position: relative !important;
        background-image: none !important;
      }
      .playControls[data-ouwave-wave-bar='true'] .playControl > * {
        opacity: 0 !important;
      }
      .playControls[data-ouwave-wave-bar='true'] .playControl::after {
        content: '';
        position: absolute;
        inset: 0;
        background-repeat: no-repeat;
        background-position: center;
        background-size: 16px 16px;
        pointer-events: none;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23111111'%3E%3Cpath d='M8 5v14l11-7z'/%3E%3C/svg%3E");
      }
      .playControls[data-ouwave-wave-bar='true'] .playControl.playing::after {
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23111111'%3E%3Crect x='6' y='5' width='4.2' height='14' rx='1'/%3E%3Crect x='13.8' y='5' width='4.2' height='14' rx='1'/%3E%3C/svg%3E");
      }
      body.theme-light .playControls[data-ouwave-wave-bar='true'] .playControl::after {
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23ffffff'%3E%3Cpath d='M8 5v14l11-7z'/%3E%3C/svg%3E");
      }
      body.theme-light .playControls[data-ouwave-wave-bar='true'] .playControl.playing::after {
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23ffffff'%3E%3Crect x='6' y='5' width='4.2' height='14' rx='1'/%3E%3Crect x='13.8' y='5' width='4.2' height='14' rx='1'/%3E%3C/svg%3E");
      }
      .ouwave-badge {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
        flex: 1;
        padding: 0 8px;
      }
      .ouwave-badge-art-wrap {
        width: 30px;
        height: 30px;
        border-radius: 2px;
        flex-shrink: 0;
        position: relative;
        overflow: hidden;
        background: #24242a;
        border: 1px solid rgba(255,255,255,0.12);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }
      .ouwave-badge-art-fallback {
        color: var(--ow-accent, #ff5500);
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0.85;
      }
      .ouwave-badge-art {
        position: absolute;
        inset: 0;
        width: 30px;
        height: 30px;
        border-radius: 2px;
        object-fit: cover;
        background: #24242a;
        cursor: pointer;
      }
      .ouwave-badge-meta {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1;
        line-height: 1.25;
      }
      .ouwave-badge-artist,
      .ouwave-badge-artist:link,
      .ouwave-badge-artist:visited,
      .ouwave-badge-artist:focus,
      .ouwave-badge-artist:active {
        font-size: 11px;
        color: #999 !important;
        text-decoration: none !important;
        outline: none !important;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        cursor: pointer;
      }
      .ouwave-badge-artist:hover { color: #ccc !important; }
      .ouwave-badge-title,
      .ouwave-badge-title:link,
      .ouwave-badge-title:visited,
      .ouwave-badge-title:focus,
      .ouwave-badge-title:active {
        font-size: 12px;
        color: #fff !important;
        font-weight: 500;
        text-decoration: none !important;
        outline: none !important;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        cursor: pointer;
      }
      .ouwave-badge-title:hover { color: var(--ow-accent, #ff5500) !important; }
      body.theme-light .ouwave-badge-title,
      body.theme-light .ouwave-badge-title:link,
      body.theme-light .ouwave-badge-title:visited,
      body.theme-light .ouwave-badge-title:focus,
      body.theme-light .ouwave-badge-title:active { color: #121212 !important; }
      body.theme-light .ouwave-badge-artist,
      body.theme-light .ouwave-badge-artist:link,
      body.theme-light .ouwave-badge-artist:visited,
      body.theme-light .ouwave-badge-artist:focus,
      body.theme-light .ouwave-badge-artist:active { color: #666 !important; }
      .ouwave-badge-like {
        background: transparent;
        border: none;
        color: #999;
        cursor: pointer;
        padding: 4px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .ouwave-badge-like:hover,
      .ouwave-badge-like.liked {
        color: var(--ow-accent, #ff5500);
      }
      .ouwave-timeline {
        display: flex;
        align-items: center;
        gap: 10px;
        flex: 1;
        min-width: 140px;
        padding: 0 10px;
        user-select: none;
      }
      .ouwave-tl-time {
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: #999;
        min-width: 34px;
        text-align: center;
      }
      .ouwave-tl-time.passed { color: var(--ow-accent, #ff5500); }
      .ouwave-tl-bar-wrap {
        position: relative;
        flex: 1;
        height: 16px;
        display: flex;
        align-items: center;
        cursor: pointer;
      }
      .ouwave-tl-bg {
        position: relative;
        width: 100%;
        height: 2px;
        background: rgba(255,255,255,0.2);
        border-radius: 99px;
      }
      body.theme-light .ouwave-tl-bg { background: rgba(0,0,0,0.18); }
      .ouwave-tl-fill {
        position: absolute;
        inset: 0 auto 0 0;
        background: var(--ow-accent, #ff5500);
        border-radius: 99px;
      }
      .ouwave-tl-handle {
        position: absolute;
        top: 50%;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--ow-accent, #ff5500);
        transform: translate(-50%, -50%);
        opacity: 0;
        transition: opacity 0.12s ease;
      }
      .ouwave-tl-bar-wrap:hover .ouwave-tl-handle { opacity: 1; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  private bindIfNeeded(): HTMLElement | null {
    const root = document.querySelector<HTMLElement>('.playControls');
    if (!root) return null;
    if (this.attachedRoot !== root) {
      this.unbind();
      this.attachedRoot = root;
      root.addEventListener('click', this.onClickCapture, true);
      root.addEventListener('pointerdown', this.onPointerDownCapture, true);
      window.addEventListener('pointermove', this.onPointerMove, true);
      window.addEventListener('pointerup', this.onPointerUp, true);
    }
    const volEl = root.querySelector<HTMLElement>('.volume');
    if (volEl && !this.volHoverBound.has(volEl)) {
      this.volHoverBound.add(volEl);
      const resync = () => {
        if (!this.active || !this.state || !this.attachedRoot) return;
        window.requestAnimationFrame(() => {
          if (this.active && this.state && this.attachedRoot) {
            this.syncVolumeVisual(this.attachedRoot, this.state.volume, this.state.muted);
          }
        });
      };
      volEl.addEventListener('pointerenter', resync);
      volEl.addEventListener('mouseenter', resync);
    }
    return root;
  }

  private unbind(): void {
    this.release();
    if (!this.attachedRoot) return;
    this.attachedRoot.removeEventListener('click', this.onClickCapture, true);
    this.attachedRoot.removeEventListener('pointerdown', this.onPointerDownCapture, true);
    window.removeEventListener('pointermove', this.onPointerMove, true);
    window.removeEventListener('pointerup', this.onPointerUp, true);
    this.attachedRoot = null;
    this.draggingTimeline = false;
    this.draggingVolume = false;
  }

  private ensureWaveBadge(root: HTMLElement): HTMLElement | null {
    const slot = root.querySelector<HTMLElement>('.playControls__soundBadge');
    if (!slot) return null;
    if (!this.waveBadgeEl) {
      const el = document.createElement('div');
      el.className = 'playbackSoundBadge ouwave-badge';
      el.setAttribute('data-ouwave-ugc', 'true');
      el.innerHTML = `
        <div class="ouwave-badge-art-wrap">
          <span class="ouwave-badge-art-fallback" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>
            </svg>
          </span>
          <img class="ouwave-badge-art" alt="" style="display:none" />
        </div>
        <div class="ouwave-badge-meta">
          <a class="ouwave-badge-artist"></a>
          <a class="ouwave-badge-title"></a>
        </div>
        <button type="button" class="ouwave-badge-like" aria-label="Лайк" title="Лайк">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
          </svg>
        </button>
      `;

      el.querySelector('.ouwave-badge-art-wrap')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (this.state?.track?.permalink_url) {
          this.navigateSpa(this.state.track.permalink_url);
          this.handlers.onInteraction('Открыт трек из нижнего плеера');
        }
      });
      el.querySelector('.ouwave-badge-title')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (this.state?.track?.permalink_url) {
          this.navigateSpa(this.state.track.permalink_url);
          this.handlers.onInteraction('Открыт трек из нижнего плеера');
        }
      });
      el.querySelector('.ouwave-badge-artist')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (this.state?.track?.user?.permalink_url) {
          this.navigateSpa(this.state.track.user.permalink_url);
          this.handlers.onInteraction('Открыт артист из нижнего плеера');
        }
      });
      el.querySelector('.ouwave-badge-like')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.handlers.onToggleLike();
        this.handlers.onInteraction('Лайк из нижнего плеера');
      });

      this.waveBadgeEl = el;
    }
    if (this.waveBadgeEl.parentElement !== slot) {
      slot.appendChild(this.waveBadgeEl);
    }
    return this.waveBadgeEl;
  }

  private ensureWaveTimeline(root: HTMLElement): HTMLElement | null {
    const slot = root.querySelector<HTMLElement>('.playControls__timeline');
    if (!slot) return null;
    if (!this.waveTimelineEl) {
      const el = document.createElement('div');
      el.className = 'ouwave-timeline';
      el.innerHTML = `
        <span class="ouwave-tl-time passed">0:00</span>
        <div class="ouwave-tl-bar-wrap" role="slider" aria-label="Перемотка">
          <div class="ouwave-tl-bg">
            <div class="ouwave-tl-fill" style="width:0%"></div>
            <div class="ouwave-tl-handle" style="left:0%"></div>
          </div>
        </div>
        <span class="ouwave-tl-time total">0:00</span>
      `;
      this.waveTimelineEl = el;
    }
    if (this.waveTimelineEl.parentElement !== slot) {
      slot.appendChild(this.waveTimelineEl);
    }
    return this.waveTimelineEl;
  }

  private syncVolumeVisual(root: HTMLElement, volume: number, muted: boolean): void {
    const ratio = muted ? 0 : Math.max(0, Math.min(1, volume));
    const volWrap = root.querySelector<HTMLElement>('.volume');
    if (volWrap) {
      volWrap.classList.toggle('muted', muted || ratio === 0);
      volWrap.setAttribute('aria-valuenow', String(Math.round(ratio * 100) / 100));
    }

    const wrapper = root.querySelector<HTMLElement>('.volume__sliderWrapper');
    if (wrapper) {
      wrapper.setAttribute('aria-valuenow', String(Math.round(ratio * 100) / 100));
    }

    // Measure live SoundCloud slider geometry (never hardcode heights that drift across themes/zoom)
    const prog = root.querySelector<HTMLElement>('.volume__sliderProgress');
    const handle = root.querySelector<HTMLElement>('.volume__sliderHandle');
    const bg = root.querySelector<HTMLElement>('.volume__sliderBackground');

    let trackTop = 19;
    let trackHeight = 120;
    let bottomPx = 13;
    let handleH = 14;

    if (wrapper && bg) {
      const wRect = wrapper.getBoundingClientRect();
      const bRect = bg.getBoundingClientRect();
      if (wRect.height > 20 && bRect.height > 10) {
        trackTop = bRect.top - wRect.top;
        trackHeight = bRect.height;
        bottomPx = Math.max(0, wRect.bottom - bRect.bottom);
      } else if (bg.offsetHeight > 10 && wrapper.clientHeight > 20) {
        trackTop = bg.offsetTop;
        trackHeight = bg.offsetHeight;
        bottomPx = Math.max(0, wrapper.clientHeight - (trackTop + trackHeight));
      }
    }
    if (handle) {
      const hRect = handle.getBoundingClientRect();
      if (hRect.height > 4) handleH = hRect.height;
      else if (handle.offsetHeight > 4) handleH = handle.offsetHeight;
    }

    const fillPx = Math.round(trackHeight * ratio);
    const rawHandleTop = Math.round(trackTop + trackHeight * (1 - ratio) - handleH / 2);
    const minTop = Math.round(trackTop - 2);
    const maxTop = Math.round(trackTop + trackHeight - handleH + 2);
    const handleTop = Math.max(minTop, Math.min(maxTop, rawHandleTop));

    if (prog) {
      prog.style.setProperty('display', 'block', 'important');
      prog.style.setProperty('opacity', '1', 'important');
      prog.style.setProperty('top', 'auto', 'important');
      prog.style.setProperty('bottom', `${bottomPx}px`, 'important');
      prog.style.setProperty('height', `${fillPx}px`, 'important');
      prog.style.setProperty('background-color', 'var(--ow-accent, #ff5500)', 'important');
    }
    if (handle) {
      handle.style.setProperty('top', `${handleTop}px`, 'important');
      handle.style.setProperty('bottom', 'auto', 'important');
      handle.style.setProperty('background-color', 'var(--ow-accent, #ff5500)', 'important');
      handle.style.setProperty('border-color', 'var(--ow-accent, #ff5500)', 'important');
    }
  }

  sync(state: BottomPlayerState, active: boolean): void {
    this.ensureStyle();
    this.state = state;
    this.active = active && Boolean(state.track);

    const root = this.bindIfNeeded();
    if (!root) return;

    if (!this.active || !state.track) {
      this.release();
      return;
    }

    root.setAttribute('data-ouwave-wave-bar', 'true');
    if (!root.classList.contains('m-visible')) {
      root.classList.add('m-visible');
    }

    // Play/Pause button visual
    const playBtn = root.querySelector<HTMLElement>('.playControl');
    if (playBtn) {
      playBtn.classList.toggle('playing', state.playing);
      playBtn.setAttribute('aria-label', state.playing ? 'Пауза (Моя волна)' : 'Воспроизвести (Моя волна)');
      playBtn.setAttribute('title', state.playing ? 'Пауза (Моя волна)' : 'Воспроизвести (Моя волна)');
    }

    // Wave sibling badge (leaves SoundCloud's native React badge 100% untouched!)
    const badge = this.ensureWaveBadge(root);
    if (badge) {
      const realArt = state.track.artwork_url || '';
      const avatarArt = state.track.user?.avatar_url || '';
      const primaryArt = realArt || avatarArt;
      const fallbackArt = realArt && avatarArt ? avatarArt : '';
      const img = badge.querySelector<HTMLImageElement>('.ouwave-badge-art');
      if (img && img.dataset.owTrackId !== String(state.track.id)) {
        const trackObj = state.track;
        const trackIdStr = String(trackObj.id);
        img.dataset.owTrackId = trackIdStr;
        img.dataset.owRetried = '0';
        img.dataset.owExtTried = '0';
        img.dataset.owFallback = fallbackArt;
        img.dataset.owAvatar = avatarArt;
        img.onload = () => {
          if (img.dataset.owTrackId === trackIdStr) {
            img.style.display = 'block';
            const loadedUrl = img.currentSrc || img.src;
            // Never cache artist avatar as the track cover!
            const isAvatar = Boolean(img.dataset.owAvatar && loadedUrl === img.dataset.owAvatar && realArt);
            if (loadedUrl && !isAvatar && !loadedUrl.startsWith('data:')) {
              void captureArtworkToCache(trackObj.id, img, loadedUrl);
            }
          }
        };
        const tryExternalCover = () => {
          if (img.dataset.owExtTried === '1' || img.dataset.owTrackId !== trackIdStr) {
            const fb = img.dataset.owFallback || '';
            if (fb && img.src !== fb) {
              img.dataset.owFallback = '';
              img.src = fb;
            } else {
              img.style.display = 'none';
            }
            return;
          }
          img.dataset.owExtTried = '1';
          void findExternalArtwork(trackObj.title, trackObj.user?.username).then((ext) => {
            if (ext && img.dataset.owTrackId === trackIdStr) {
              img.src = ext;
            } else if (img.dataset.owTrackId === trackIdStr) {
              const fb = img.dataset.owFallback || '';
              if (fb && img.src !== fb) {
                img.dataset.owFallback = '';
                img.src = fb;
              } else {
                img.style.display = 'none';
              }
            }
          });
        };
        img.onerror = () => {
          if (img.dataset.owTrackId !== trackIdStr) return;
          // Retry once after 450ms for transient ERR_CONNECTION_RESET drops on sndcdn.com
          if (img.dataset.owRetried === '0' && img.dataset.owPrimary) {
            img.dataset.owRetried = '1';
            const retryUrl = img.dataset.owPrimary;
            window.setTimeout(() => {
              if (img.dataset.owTrackId === trackIdStr) {
                img.src = retryUrl;
              }
            }, 450);
            return;
          }
          tryExternalCover();
        };
        img.dataset.owPrimary = primaryArt;
        if (primaryArt) {
          img.style.display = 'none';
          img.src = primaryArt;
        } else {
          img.removeAttribute('src');
          img.style.display = 'none';
          tryExternalCover();
        }
      }

      const artistEl = badge.querySelector<HTMLAnchorElement>('.ouwave-badge-artist');
      if (artistEl) {
        const artistName = state.track.user?.username ?? '';
        if (artistEl.textContent !== artistName) artistEl.textContent = artistName;
        artistEl.href = state.track.user?.permalink_url || '#';
        artistEl.title = artistName;
      }

      const titleEl = badge.querySelector<HTMLAnchorElement>('.ouwave-badge-title');
      if (titleEl) {
        if (titleEl.textContent !== state.track.title) titleEl.textContent = state.track.title;
        titleEl.href = state.track.permalink_url;
        titleEl.title = state.track.title;
      }

      const likeBtn = badge.querySelector<HTMLElement>('.ouwave-badge-like');
      if (likeBtn) likeBtn.classList.toggle('liked', state.liked);
    }

    // Wave sibling timeline (leaves SoundCloud's native React timeline 100% untouched!)
    const tl = this.ensureWaveTimeline(root);
    if (tl) {
      const duration = state.duration > 0 ? state.duration : state.track.duration / 1000;
      const pct = duration > 0 ? Math.max(0, Math.min(100, (state.currentTime / duration) * 100)) : 0;
      const passed = tl.querySelector('.ouwave-tl-time.passed');
      const total = tl.querySelector('.ouwave-tl-time.total');
      const fill = tl.querySelector<HTMLElement>('.ouwave-tl-fill');
      const handle = tl.querySelector<HTMLElement>('.ouwave-tl-handle');
      if (passed) passed.textContent = fmtTime(state.currentTime);
      if (total) total.textContent = fmtTime(duration);
      if (fill) fill.style.width = `${pct}%`;
      if (handle) handle.style.left = `${pct}%`;
    }

    this.syncVolumeVisual(root, state.volume, state.muted);
  }

  release(): void {
    this.active = false;
    this.draggingTimeline = false;
    this.draggingVolume = false;
    if (this.waveBadgeEl?.isConnected) this.waveBadgeEl.remove();
    if (this.waveTimelineEl?.isConnected) this.waveTimelineEl.remove();
    if (this.attachedRoot) {
      this.attachedRoot.removeAttribute('data-ouwave-wave-bar');
      // Clear any inline volume overrides so SC's native slider regains control immediately
      const prog = this.attachedRoot.querySelector<HTMLElement>('.volume__sliderProgress');
      const handle = this.attachedRoot.querySelector<HTMLElement>('.volume__sliderHandle');
      if (prog) {
        prog.style.removeProperty('height');
        prog.style.removeProperty('bottom');
        prog.style.removeProperty('top');
        prog.style.removeProperty('display');
        prog.style.removeProperty('opacity');
        prog.style.removeProperty('background-color');
      }
      if (handle) {
        handle.style.removeProperty('top');
        handle.style.removeProperty('bottom');
        handle.style.removeProperty('background-color');
        handle.style.removeProperty('border-color');
      }
    }
  }

  destroy(): void {
    this.unbind();
  }

  private navigateSpa(url: string): void {
    try {
      const parsed = new URL(url, location.origin);
      if (parsed.origin !== location.origin) {
        location.href = url;
        return;
      }
      history.pushState({}, '', parsed.pathname + parsed.search + parsed.hash);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch {
      location.href = url;
    }
  }

  private seekFromEvent(ev: PointerEvent | MouseEvent, wrapper: HTMLElement): void {
    const duration = this.state?.duration || (this.state?.track?.duration ?? 0) / 1000;
    if (duration <= 0) return;
    const rect = wrapper.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    this.handlers.onSeek(ratio * duration);
  }

  private volumeFromEvent(ev: PointerEvent | MouseEvent, wrapper: HTMLElement): void {
    const bg = wrapper.querySelector<HTMLElement>('.volume__sliderBackground');
    const rect = bg && bg.getBoundingClientRect().height > 0 ? bg.getBoundingClientRect() : wrapper.getBoundingClientRect();
    if (rect.height <= 0) return;
    // Account for 13px bottom / 19px top padding when falling back to wrapper rect
    const top = bg && bg.getBoundingClientRect().height > 0 ? rect.top : rect.top + 19;
    const bottom = bg && bg.getBoundingClientRect().height > 0 ? rect.bottom : rect.bottom - 13;
    const span = Math.max(1, bottom - top);
    const ratio = Math.max(0, Math.min(1, (bottom - ev.clientY) / span));
    this.handlers.onVolume(ratio > 0.98 ? 1 : ratio < 0.02 ? 0 : ratio);
  }

  private onClickCapture = (ev: MouseEvent): void => {
    if (!this.active) return;
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    if (target.closest('.playControl')) {
      ev.preventDefault();
      ev.stopPropagation();
      // Ignore synthetic programmatic clicks so PAUSE_NATIVE / SC scripts can never self-pause «Моя волна»
      if (!ev.isTrusted) return;
      this.handlers.onTogglePlay();
      this.handlers.onInteraction(this.state?.playing ? 'Пауза из нижнего плеера' : 'Пуск из нижнего плеера');
      return;
    }

    if (target.closest('.skipControl__previous')) {
      ev.preventDefault();
      ev.stopPropagation();
      this.handlers.onPrev();
      this.handlers.onInteraction('Предыдущий трек (нижний плеер)');
      return;
    }

    if (target.closest('.skipControl__next')) {
      ev.preventDefault();
      ev.stopPropagation();
      this.handlers.onNext();
      this.handlers.onInteraction('Следующий трек (нижний плеер)');
      return;
    }

    if (target.closest('.volume__button')) {
      ev.preventDefault();
      ev.stopPropagation();
      this.handlers.onToggleMute();
      this.handlers.onInteraction('Громкость (нижний плеер)');
      return;
    }

    const timeline = target.closest<HTMLElement>('.ouwave-tl-bar-wrap');
    if (timeline) {
      ev.preventDefault();
      ev.stopPropagation();
      this.seekFromEvent(ev, timeline);
      this.handlers.onInteraction('Перемотка из нижнего плеера');
    }
  };

  private onPointerDownCapture = (ev: PointerEvent): void => {
    if (!this.active) return;
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    const timeline = target.closest<HTMLElement>('.ouwave-tl-bar-wrap');
    if (timeline) {
      ev.preventDefault();
      ev.stopPropagation();
      this.draggingTimeline = true;
      this.seekFromEvent(ev, timeline);
      this.handlers.onInteraction('Перемотка из нижнего плеера');
      return;
    }

    // Also treat clicks on .volume__sliderWrapper nicely without letting SC override with stale volume
    const volSlider = target.closest<HTMLElement>('.volume__sliderWrapper');
    if (volSlider) {
      ev.preventDefault();
      ev.stopPropagation();
      this.draggingVolume = true;
      this.volumeFromEvent(ev, volSlider);
      this.handlers.onInteraction('Громкость (нижний плеер)');
    }
  };

  private onPointerMove = (ev: PointerEvent): void => {
    if (!this.active || !this.attachedRoot) return;
    if (this.draggingTimeline) {
      const timeline = this.waveTimelineEl?.querySelector<HTMLElement>('.ouwave-tl-bar-wrap');
      if (timeline) this.seekFromEvent(ev, timeline);
    } else if (this.draggingVolume) {
      const volSlider = this.attachedRoot.querySelector<HTMLElement>('.volume__sliderWrapper');
      if (volSlider) this.volumeFromEvent(ev, volSlider);
    }
  };

  private onPointerUp = (): void => {
    this.draggingTimeline = false;
    this.draggingVolume = false;
  };
}
