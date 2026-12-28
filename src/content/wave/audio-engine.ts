import Hls from 'hls.js';
import { EqualizerAudioEngine } from '../../shared/eq-engine';
import { DEFAULT_EQ_SETTINGS } from '../../shared/eq-presets';
import { upgradeArtworkUrl } from '../../shared/sc-api';
import { clampPlaybackRate, clampReverbMix } from '../../shared/stats';
import {
  DEFAULT_WAVE_FX,
  type EqualizerSettings,
  type ResolvedTrackStream,
  type WaveAudioFx,
} from '../../shared/types';

export interface WaveAudioCallbacks {
  onStateChange: (state: {
    playing: boolean;
    loading: boolean;
    currentTime: number;
    duration: number;
    buffered: number;
    audioReactive: boolean;
  }) => void;
  onEnded: () => void;
  onError: (msg: string) => void;
  onSeekBack: (deltaSeconds: number) => void;
  onPrevAction: () => void;
  onNextAction: () => void;
}

export class WaveAudioPlayer {
  readonly audio: HTMLAudioElement;
  private hls: Hls | null = null;
  private eqEngine: EqualizerAudioEngine | null = null;
  private eqSettings: EqualizerSettings = DEFAULT_EQ_SETTINGS;
  private callbacks: WaveAudioCallbacks;
  private activeObjectUrls = new Set<string>();
  private currentAbort: AbortController | null = null;
  private currentStream: ResolvedTrackStream | null = null;
  private retriedWithoutCors = false;
  private audioReactive = false;
  private loading = false;
  private maxObservedTime = 0;
  private listenedSeconds = 0;
  private lastTickTime: number | null = null;
  private volume = 0.7;
  private muted = false;
  private fx: WaveAudioFx = { ...DEFAULT_WAVE_FX };

  constructor(callbacks: WaveAudioCallbacks, initialEq: EqualizerSettings, initialVolume = 0.7) {
    this.callbacks = callbacks;
    this.eqSettings = initialEq;
    this.volume = Math.max(0, Math.min(1, initialVolume));

    this.audio = document.createElement('audio');
    this.audio.setAttribute('data-ouwave-player', 'true');
    this.audio.preload = 'auto';
    this.audio.volume = this.volume;
    this.audio.crossOrigin = 'anonymous';
    this.audio.style.display = 'none';
    document.documentElement.appendChild(this.audio);

    this.bindAudioEvents();
    this.bindMediaSession();
  }

  private emitState(): void {
    const duration =
      Number.isFinite(this.audio.duration) && this.audio.duration > 0
        ? this.audio.duration
        : (this.currentStream?.track.duration ?? 0) / 1000;
    let buffered = 0;
    if (this.audio.buffered.length > 0 && duration > 0) {
      buffered = this.audio.buffered.end(this.audio.buffered.length - 1);
    }

    this.callbacks.onStateChange({
      playing: !this.audio.paused && !this.audio.ended,
      loading: this.loading,
      currentTime: this.audio.currentTime || 0,
      duration,
      buffered,
      audioReactive: this.audioReactive,
    });
  }

  private bindAudioEvents(): void {
    this.audio.addEventListener('play', () => {
      this.lastTickTime = this.audio.currentTime;
      this.emitState();
    });
    this.audio.addEventListener('pause', () => {
      this.lastTickTime = null;
      this.emitState();
    });
    this.audio.addEventListener('waiting', () => {
      this.loading = true;
      this.emitState();
    });
    this.audio.addEventListener('playing', () => {
      this.loading = false;
      this.emitState();
    });
    this.audio.addEventListener('canplay', () => {
      this.loading = false;
      this.emitState();
    });
    this.audio.addEventListener('timeupdate', () => {
      const nowT = this.audio.currentTime;
      if (nowT > this.maxObservedTime) this.maxObservedTime = nowT;
      if (this.lastTickTime !== null && !this.audio.paused) {
        const dt = nowT - this.lastTickTime;
        if (dt > 0 && dt < 2.5) {
          this.listenedSeconds += dt;
        }
      }
      this.lastTickTime = nowT;
      this.emitState();
    });
    this.audio.addEventListener('ended', () => {
      this.lastTickTime = null;
      this.callbacks.onEnded();
    });
    this.audio.addEventListener('error', () => {
      if (this.currentStream && !this.retriedWithoutCors) {
        // Safe fallback without crossOrigin so audio never breaks on strict CORS CDNs
        this.retriedWithoutCors = true;
        this.audioReactive = false;
        void this.loadStream(this.currentStream, true, true);
        return;
      }
      this.loading = false;
      this.emitState();
      this.callbacks.onError('Не удалось воспроизвести поток. Пробую следующий трек…');
    });
  }

  private bindMediaSession(): void {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('play', () => {
        void this.play();
      });
      ms.setActionHandler('pause', () => {
        this.pause();
      });
      ms.setActionHandler('previoustrack', () => {
        this.callbacks.onPrevAction();
      });
      ms.setActionHandler('nexttrack', () => {
        this.callbacks.onNextAction();
      });
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          this.seekTo(details.seekTime);
        }
      });
    } catch {
      // Some environments restrict specific handlers
    }
  }

  private updateMediaMetadata(stream: ResolvedTrackStream): void {
    if (!('mediaSession' in navigator)) return;
    const art = upgradeArtworkUrl(stream.track.artwork_url || stream.track.user?.avatar_url, 't500x500');
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: stream.track.title,
        artist: stream.track.user?.username ?? 'SoundCloud',
        album: 'Моя волна',
        artwork: art ? [{ src: art, sizes: '500x500', type: 'image/jpeg' }] : [],
      });
    } catch {
      // Ignore metadata errors
    }
  }

  private ensureEqAttached(): void {
    if (this.retriedWithoutCors) {
      this.audioReactive = false;
      return;
    }
    try {
      if (!this.eqEngine) {
        this.eqEngine = new EqualizerAudioEngine(this.eqSettings);
      }
      if (!this.eqEngine.isAttached(this.audio)) {
        this.eqEngine.attachMediaElement(this.audio);
      }
      this.eqEngine.applySettings(this.eqSettings);
      this.eqEngine.setReverbMix(this.fx.reverbMix);
      this.audioReactive = true;
    } catch {
      this.audioReactive = false;
    }
  }

  applyAudioFx(next: WaveAudioFx): void {
    this.fx = {
      ...next,
      playbackRate: clampPlaybackRate(next.playbackRate),
      reverbMix: clampReverbMix(next.reverbMix),
    };
    this.applyPlaybackRateToElement();
    if (this.eqEngine) {
      this.eqEngine.setReverbMix(this.fx.reverbMix);
    }
  }

  private applyPlaybackRateToElement(): void {
    const el = this.audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    el.preservesPitch = this.fx.preservesPitch;
    if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = this.fx.preservesPitch;
    if ('mozPreservesPitch' in el) el.mozPreservesPitch = this.fx.preservesPitch;
    el.playbackRate = this.fx.playbackRate;
  }

  getAudioFx(): WaveAudioFx {
    return this.fx;
  }

  updateEqSettings(settings: EqualizerSettings): void {
    this.eqSettings = settings;
    if (this.eqEngine) {
      this.eqEngine.applySettings(settings);
    }
  }

  getAudioBands(): { bass: number; mid: number; treble: number; beat: number } {
    if (!this.eqEngine || !this.audioReactive || this.audio.paused) {
      return { bass: 0, mid: 0, treble: 0, beat: 0 };
    }
    return this.eqEngine.getAudioBands();
  }

  getEnergyLevel(): number {
    if (!this.eqEngine || !this.audioReactive || this.audio.paused) return 0;
    return this.eqEngine.getEnergyLevel();
  }

  getListenedStats(): { listenedSeconds: number; durationSeconds: number; maxTime: number } {
    const durationSeconds =
      Number.isFinite(this.audio.duration) && this.audio.duration > 0
        ? this.audio.duration
        : (this.currentStream?.track.duration ?? 0) / 1000;
    return {
      listenedSeconds: this.listenedSeconds,
      durationSeconds,
      maxTime: this.maxObservedTime,
    };
  }

  getCurrentAbortSignal(): AbortSignal {
    this.currentAbort?.abort();
    this.currentAbort = new AbortController();
    return this.currentAbort.signal;
  }

  /** Strict memory cleanup before switching tracks */
  cleanupCurrentBuffer(): void {
    if (this.hls) {
      try {
        this.hls.destroy();
      } catch {
        // Ignore
      }
      this.hls = null;
    }

    try {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch {
      // Ignore
    }

    for (const url of this.activeObjectUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore
      }
    }
    this.activeObjectUrls.clear();
  }

  async loadStream(
    stream: ResolvedTrackStream,
    autoplay = true,
    disableCors = false,
  ): Promise<void> {
    this.cleanupCurrentBuffer();
    this.currentStream = stream;
    this.loading = true;
    if (!disableCors) {
      this.retriedWithoutCors = false;
      this.maxObservedTime = 0;
      this.listenedSeconds = 0;
      this.lastTickTime = null;
      this.audio.crossOrigin = 'anonymous';
    } else {
      this.audio.removeAttribute('crossorigin');
    }

    this.updateMediaMetadata(stream);
    this.emitState();

    if (stream.protocol === 'hls' && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: false, // MV3 CSP safe
        backBufferLength: 30,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        startPosition: 0,
        xhrSetup: (xhr) => {
          xhr.withCredentials = false;
        },
      });
      this.hls = hls;

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !this.retriedWithoutCors) {
          this.retriedWithoutCors = true;
          this.audioReactive = false;
          void this.loadStream(stream, autoplay, true);
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          this.loading = false;
          this.emitState();
          this.callbacks.onError('Ошибка HLS-потока. Переключаюсь дальше…');
        }
      });

      hls.attachMedia(this.audio);
      hls.loadSource(stream.streamUrl);
    } else {
      this.audio.src = stream.streamUrl;
    }

    if (!disableCors && !this.audio.hasAttribute('crossorigin')) {
      this.audio.crossOrigin = 'anonymous';
    }

    if (!disableCors) {
      this.ensureEqAttached();
    }
    this.applyPlaybackRateToElement();

    if (autoplay) {
      await this.play();
    }
  }

  async play(): Promise<void> {
    if (this.eqEngine) {
      await this.eqEngine.resume();
    }
    try {
      await this.audio.play();
    } catch {
      this.loading = false;
      this.emitState();
    }
  }

  pause(): void {
    this.audio.pause();
    this.emitState();
  }

  seekTo(targetSeconds: number): void {
    const prevTime = this.audio.currentTime || 0;
    const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    const clamped = duration > 0 ? Math.max(0, Math.min(duration, targetSeconds)) : Math.max(0, targetSeconds);

    const deltaBack = prevTime - clamped;
    this.audio.currentTime = clamped;
    this.lastTickTime = clamped;
    this.emitState();

    if (deltaBack > 0) {
      this.callbacks.onSeekBack(deltaBack);
    }
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.volume = clamped;
    this.audio.volume = this.muted ? 0 : clamped;
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.audio.volume = muted ? 0 : this.volume;
  }

  isMuted(): boolean {
    return this.muted;
  }

  destroy(): void {
    this.currentAbort?.abort();
    this.cleanupCurrentBuffer();
    if (this.eqEngine) {
      void this.eqEngine.destroy();
      this.eqEngine = null;
    }
    this.audio.remove();
  }
}
