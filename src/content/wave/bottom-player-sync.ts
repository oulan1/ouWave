import { upgradeArtworkUrl } from '../../shared/sc-api';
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

function setTimeEl(el: Element | null, text: string): void {
  if (!el) return;
  const spans = el.querySelectorAll('span');
  const target = spans.length > 0 ? spans[spans.length - 1] : el;
  if (target.textContent !== text) target.textContent = text;
}

/**
 * Mirrors the active «Моя волна» track inside SoundCloud's bottom `.playControls` bar
 * and intercepts interactions in capture phase so both players stay tightly in sync.
 */
export class BottomPlayerSync {
  private active = false;
  private handlers: BottomPlayerHandlers;
  private state: BottomPlayerState | null = null;
  private attachedRoot: HTMLElement | null = null;
  private draggingTimeline = false;
  private draggingVolume = false;

  constructor(handlers: BottomPlayerHandlers) {
    this.handlers = handlers;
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
    return root;
  }

  private unbind(): void {
    if (!this.attachedRoot) return;
    this.attachedRoot.removeEventListener('click', this.onClickCapture, true);
    this.attachedRoot.removeEventListener('pointerdown', this.onPointerDownCapture, true);
    window.removeEventListener('pointermove', this.onPointerMove, true);
    window.removeEventListener('pointerup', this.onPointerUp, true);
    this.attachedRoot.removeAttribute('data-ouwave-synced');
    this.attachedRoot = null;
    this.draggingTimeline = false;
    this.draggingVolume = false;
  }

  sync(state: BottomPlayerState, active: boolean): void {
    this.state = state;
    this.active = active && Boolean(state.track);

    const root = this.bindIfNeeded();
    if (!root) return;

    if (!this.active || !state.track) {
      root.removeAttribute('data-ouwave-synced');
      return;
    }

    root.setAttribute('data-ouwave-synced', 'true');
    if (!root.classList.contains('m-visible')) {
      root.classList.add('m-visible');
    }

    // Play/Pause button state
    const playBtn = root.querySelector<HTMLElement>('.playControl');
    if (playBtn) {
      playBtn.classList.toggle('playing', state.playing);
      playBtn.setAttribute('aria-label', state.playing ? 'Пауза (Моя волна)' : 'Воспроизвести (Моя волна)');
      playBtn.setAttribute('title', state.playing ? 'Пауза (Моя волна)' : 'Воспроизвести (Моя волна)');
    }

    // Timeline progress
    const duration = state.duration > 0 ? state.duration : state.track.duration / 1000;
    const pct = duration > 0 ? Math.max(0, Math.min(100, (state.currentTime / duration) * 100)) : 0;

    setTimeEl(root.querySelector('.playbackTimeline__timePassed'), fmtTime(state.currentTime));
    setTimeEl(root.querySelector('.playbackTimeline__duration'), fmtTime(duration));

    const bar = root.querySelector<HTMLElement>('.playbackTimeline__progressBar');
    if (bar) {
      bar.style.width = `${pct}%`;
    }
    const handle = root.querySelector<HTMLElement>('.playbackTimeline__progressHandle');
    if (handle) {
      handle.style.left = `${pct}%`;
    }

    // Artwork: update EVERY nested layer (img, .sc-artwork, .image__full, spans) so old cover never peeks through
    const art = upgradeArtworkUrl(
      state.track.artwork_url || state.track.user?.avatar_url,
      't200x200',
    );
    const avatarAnchor = root.querySelector<HTMLAnchorElement>('.playbackSoundBadge__avatar');
    if (avatarAnchor) {
      if (avatarAnchor.getAttribute('href') !== state.track.permalink_url) {
        avatarAnchor.setAttribute('href', state.track.permalink_url);
      }
      if (art) {
        const imgs = avatarAnchor.querySelectorAll<HTMLImageElement>('img');
        imgs.forEach((img) => {
          img.removeAttribute('srcset');
          if (img.src !== art) img.src = art;
          img.style.opacity = '1';
        });

        const artLayers = avatarAnchor.querySelectorAll<HTMLElement>(
          '.sc-artwork, .image__full, [style*="background-image"], span',
        );
        const targetBg = `url("${art}")`;
        artLayers.forEach((el) => {
          // Only paint visual box layers (skip screen-reader text spans)
          if (el.classList.contains('sc-visuallyhidden')) return;
          if (el.style.backgroundImage !== targetBg) {
            el.setAttribute('data-ouwave-art', '1');
            el.style.setProperty('background-image', targetBg, 'important');
            el.style.setProperty('background-size', 'cover', 'important');
            el.style.setProperty('background-position', 'center', 'important');
            el.style.setProperty('opacity', '1', 'important');
          }
        });
      }
    }

    // Title & Artist links (marked as UGC so localizer leaves them alone!)
    const titleLink = root.querySelector<HTMLAnchorElement>('.playbackSoundBadge__titleLink');
    if (titleLink) {
      titleLink.setAttribute('data-ouwave-ugc', 'true');
      const spans = titleLink.querySelectorAll('span');
      const labelEl = spans.length > 0 ? spans[spans.length - 1] : titleLink;
      if (labelEl.textContent !== state.track.title) labelEl.textContent = state.track.title;
      if (titleLink.getAttribute('href') !== state.track.permalink_url) {
        titleLink.setAttribute('href', state.track.permalink_url);
      }
      titleLink.setAttribute('title', state.track.title);
    }

    const artistLink = root.querySelector<HTMLAnchorElement>('.playbackSoundBadge__lightLink');
    if (artistLink) {
      artistLink.setAttribute('data-ouwave-ugc', 'true');
      const artistName = state.track.user?.username ?? '';
      if (artistLink.textContent !== artistName) artistLink.textContent = artistName;
      if (state.track.user?.permalink_url) {
        artistLink.setAttribute('href', state.track.user.permalink_url);
      }
      artistLink.setAttribute('title', artistName);
    }

    // Like state
    const likeBtn = root.querySelector<HTMLElement>('.playbackSoundBadge__like');
    if (likeBtn) {
      likeBtn.classList.toggle('sc-button-selected', state.liked);
      likeBtn.setAttribute('aria-pressed', state.liked ? 'true' : 'false');
    }

    // Volume visual
    const volPct = state.muted ? 0 : Math.round(state.volume * 100);
    const volProg = root.querySelector<HTMLElement>('.volume__sliderProgress');
    if (volProg) volProg.style.height = `${volPct}%`;
    const volHandle = root.querySelector<HTMLElement>('.volume__sliderHandle');
    if (volHandle) volHandle.style.top = `${100 - volPct}%`;
    const volWrap = root.querySelector<HTMLElement>('.volume');
    if (volWrap) volWrap.classList.toggle('muted', state.muted || state.volume === 0);
  }

  release(): void {
    this.active = false;
    if (!this.attachedRoot) return;
    this.attachedRoot.removeAttribute('data-ouwave-synced');
    this.attachedRoot.querySelectorAll<HTMLElement>('[data-ouwave-art="1"]').forEach((el) => {
      el.removeAttribute('data-ouwave-art');
      el.style.removeProperty('background-image');
      el.style.removeProperty('background-size');
      el.style.removeProperty('background-position');
      el.style.removeProperty('opacity');
    });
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
    const rect = wrapper.getBoundingClientRect();
    if (rect.height <= 0) return;
    const ratio = Math.max(0, Math.min(1, (rect.bottom - ev.clientY) / rect.height));
    this.handlers.onVolume(ratio);
  }

  private onClickCapture = (ev: MouseEvent): void => {
    if (!this.active) return;
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    if (target.closest('.playControl')) {
      ev.preventDefault();
      ev.stopPropagation();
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

    if (target.closest('.playbackSoundBadge__like')) {
      ev.preventDefault();
      ev.stopPropagation();
      this.handlers.onToggleLike();
      this.handlers.onInteraction('Лайк из нижнего плеера');
      return;
    }

    if (target.closest('.volume__button')) {
      ev.preventDefault();
      ev.stopPropagation();
      this.handlers.onToggleMute();
      this.handlers.onInteraction('Громкость (нижний плеер)');
      return;
    }

    // Title & Artist clicks: override SC's React/Backbone SPA handler so it opens OUR track/artist!
    if (
      target.closest('.playbackSoundBadge__avatar') ||
      target.closest('.playbackSoundBadge__titleLink') ||
      target.closest('.playbackSoundBadge__title')
    ) {
      const url = this.state?.track?.permalink_url;
      if (url) {
        ev.preventDefault();
        ev.stopPropagation();
        this.navigateSpa(url);
        this.handlers.onInteraction('Открыт трек из нижнего плеера');
        return;
      }
    }

    if (target.closest('.playbackSoundBadge__lightLink')) {
      const url = this.state?.track?.user?.permalink_url;
      if (url) {
        ev.preventDefault();
        ev.stopPropagation();
        this.navigateSpa(url);
        this.handlers.onInteraction('Открыт артист из нижнего плеера');
        return;
      }
    }

    const timeline = target.closest<HTMLElement>('.playbackTimeline__progressWrapper');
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

    // Title & Artist clicks: override SC's React/Backbone SPA handler so it opens OUR track/artist!
    if (
      target.closest('.playbackSoundBadge__avatar') ||
      target.closest('.playbackSoundBadge__titleLink') ||
      target.closest('.playbackSoundBadge__title')
    ) {
      const url = this.state?.track?.permalink_url;
      if (url) {
        ev.preventDefault();
        ev.stopPropagation();
        this.navigateSpa(url);
        this.handlers.onInteraction('Открыт трек из нижнего плеера');
        return;
      }
    }

    if (target.closest('.playbackSoundBadge__lightLink')) {
      const url = this.state?.track?.user?.permalink_url;
      if (url) {
        ev.preventDefault();
        ev.stopPropagation();
        this.navigateSpa(url);
        this.handlers.onInteraction('Открыт артист из нижнего плеера');
        return;
      }
    }

    const timeline = target.closest<HTMLElement>('.playbackTimeline__progressWrapper');
    if (timeline) {
      ev.preventDefault();
      ev.stopPropagation();
      this.draggingTimeline = true;
      this.seekFromEvent(ev, timeline);
      this.handlers.onInteraction('Перемотка из нижнего плеера');
      return;
    }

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
      const timeline = this.attachedRoot.querySelector<HTMLElement>('.playbackTimeline__progressWrapper');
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
