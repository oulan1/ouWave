import { EqualizerAudioEngine } from '../shared/eq-engine';
import { DEFAULT_EQ_SETTINGS } from '../shared/eq-presets';
import type { EqualizerSettings, NativeEqStatus } from '../shared/types';

/**
 * Safely hooks SoundCloud's native <audio> elements in MAIN world.
 * Never causes silent playback: only creates MediaElementAudioSourceNode
 * when the audio source is same-origin / blob (MediaSource MSE) OR verified CORS-safe.
 */
export class NativeEqBridge {
  private engine: EqualizerAudioEngine | null = null;
  private settings: EqualizerSettings = DEFAULT_EQ_SETTINGS;
  private status: NativeEqStatus = 'idle';
  private knownElements = new Set<HTMLAudioElement>();
  private hookedElements = new WeakSet<HTMLAudioElement>();
  private skippedElements = new WeakSet<HTMLAudioElement>();
  private onStatus: (status: NativeEqStatus) => void;
  private onNativePlay: () => void;
  private onPlayState?: (state: {
    playing: boolean;
    currentTime: number;
    duration: number;
    ended: boolean;
  }) => void;
  private boundTimeEls = new WeakSet<HTMLAudioElement>();
  private installed = false;

  constructor(
    onStatus: (status: NativeEqStatus) => void,
    onNativePlay: () => void,
    onPlayState?: (state: {
      playing: boolean;
      currentTime: number;
      duration: number;
      ended: boolean;
    }) => void,
  ) {
    this.onStatus = onStatus;
    this.onNativePlay = onNativePlay;
    this.onPlayState = onPlayState;
  }

  private setStatus(status: NativeEqStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.onStatus(status);
  }

  getStatus(): NativeEqStatus {
    return this.status;
  }

  install(): void {
    if (this.installed) return;
    this.installed = true;
    const self = this;

    const origPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function patchedPlay(
      this: HTMLMediaElement,
    ): Promise<void> {
      if (
        this instanceof HTMLAudioElement &&
        this.getAttribute('data-ouwave-player') !== 'true'
      ) {
        self.knownElements.add(this);
        self.bindPlayStateEvents(this);
        self.onNativePlay();
        void self.tryAttachIfSafe(this);
      }
      return origPlay.call(this);
    };
  }

  private bindPlayStateEvents(el: HTMLAudioElement): void {
    if (this.boundTimeEls.has(el) || !this.onPlayState) return;
    this.boundTimeEls.add(el);
    let lastEmit = 0;
    const emit = (ended: boolean, force = false) => {
      const now = Date.now();
      if (!force && now - lastEmit < 1000) return;
      lastEmit = now;
      this.onPlayState?.({
        playing: !el.paused && !el.ended,
        currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
        duration: Number.isFinite(el.duration) ? el.duration : 0,
        ended,
      });
    };
    el.addEventListener('timeupdate', () => emit(false, false));
    el.addEventListener('ended', () => emit(true, true));
    el.addEventListener('pause', () => emit(false, true));
    el.addEventListener('play', () => emit(false, true));
  }

  updateSettings(settings: EqualizerSettings): void {
    this.settings = settings;
    if (this.engine) {
      this.engine.applySettings(settings);
    }
    if (settings.enabled) {
      for (const el of this.knownElements) {
        if (!el.paused) {
          void this.tryAttachIfSafe(el);
        }
      }
    }
  }

  getActiveNativeAudio(): HTMLAudioElement | null {
    // Prefer currently playing native element; else most recently loaded known element
    for (const el of this.knownElements) {
      if (!el.paused) return el;
    }
    let last: HTMLAudioElement | null = null;
    for (const el of this.knownElements) {
      if (el.currentSrc || el.src) last = el;
    }
    return last;
  }

  getNativePlaybackInfo(): {
    currentTime: number;
    duration: number;
    paused: boolean;
    volume: number;
    muted: boolean;
  } | null {
    const el = this.getActiveNativeAudio();
    if (!el) return null;
    return {
      currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
      duration: Number.isFinite(el.duration) ? el.duration : 0,
      paused: el.paused,
      volume: Number.isFinite(el.volume) ? el.volume : 1,
      muted: el.muted,
    };
  }

  seekNativeAudio(seconds: number): void {
    const el = this.getActiveNativeAudio();
    if (!el || !Number.isFinite(seconds)) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seconds;
    try {
      el.currentTime = Math.max(0, Math.min(dur, seconds));
    } catch {
      // Ignore seek errors
    }
  }

  pauseNativePlayers(): void {
    // Pause tracked <audio> elements
    for (const el of this.knownElements) {
      if (!el.paused) {
        try {
          el.pause();
        } catch {
          // Ignore
        }
      }
    }
    // Also click SC's native pause button so UI reflects paused state cleanly
    const playingBtn = document.querySelector<HTMLButtonElement>('.playControls .playControl.playing');
    if (playingBtn) {
      try {
        playingBtn.click();
      } catch {
        // Ignore
      }
    }
  }

  private isCorsSafeForMediaElement(el: HTMLAudioElement): boolean {
    const src = el.currentSrc || el.src || '';
    if (!src) return false;
    // MediaSource (blob:) and data: streams are same-origin and never taint AudioContext
    if (src.startsWith('blob:') || src.startsWith('data:')) return true;

    try {
      const parsed = new URL(src, location.origin);
      if (parsed.origin === location.origin) return true;
      // Cross-origin HTTP stream is safe ONLY if element already opted into CORS
      if (el.crossOrigin === 'anonymous' || el.crossOrigin === 'use-credentials') {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  private async tryAttachIfSafe(el: HTMLAudioElement): Promise<void> {
    if (!this.settings.enabled && !this.engine) {
      return;
    }
    if (this.hookedElements.has(el)) {
      if (this.engine) {
        await this.engine.resume();
        this.engine.applySettings(this.settings);
      }
      this.setStatus('connected');
      return;
    }
    if (this.skippedElements.has(el)) {
      return;
    }

    if (!this.isCorsSafeForMediaElement(el)) {
      // Leave native player completely untouched in direct playback (no silent-audio bug!)
      this.setStatus('cors-blocked');
      return;
    }

    try {
      if (!this.engine) {
        this.engine = new EqualizerAudioEngine(this.settings);
      }
      this.engine.attachMediaElement(el);
      this.hookedElements.add(el);
      await this.engine.resume();
      this.engine.applySettings(this.settings);
      this.setStatus('connected');
    } catch {
      this.skippedElements.add(el);
      this.setStatus('cors-blocked');
    }
  }
}
