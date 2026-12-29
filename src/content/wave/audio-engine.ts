import Hls from 'hls.js';
import { EqualizerAudioEngine } from '../../shared/eq-engine';
import { DEFAULT_EQ_SETTINGS } from '../../shared/eq-presets';
import type {
  EqualizerSettings,
  ResolvedTrackStream,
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
  onRequestCrossfade?: (remainingSeconds: number) => void;
}

/** Equal-power crossfade gains so combined perceived loudness stays flat across the fade. */
export function equalPowerGains(progress: number): { outgoing: number; incoming: number } {
  const p = Math.max(0, Math.min(1, progress));
  return {
    outgoing: Math.cos((p * Math.PI) / 2),
    incoming: Math.sin((p * Math.PI) / 2),
  };
}

/** Precomputes smooth equal-power curves for Web Audio `setValueCurveAtTime`. */
export function equalPowerCurve(steps = 32): {
  outgoing: Float32Array<ArrayBuffer>;
  incoming: Float32Array<ArrayBuffer>;
} {
  const count = Math.max(2, steps);
  const outgoing = new Float32Array(count);
  const incoming = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const g = equalPowerGains(i / (count - 1));
    outgoing[i] = g.outgoing;
    incoming[i] = g.incoming;
  }
  return { outgoing, incoming };
}

export function shouldTriggerCrossfade(
  currentTime: number,
  duration: number,
  crossfadeSeconds: number,
): boolean {
  if (crossfadeSeconds < 2) return false;
  if (!Number.isFinite(duration) || duration <= crossfadeSeconds * 2 + 1) return false;
  const remaining = duration - currentTime;
  return remaining > 0.25 && remaining <= crossfadeSeconds;
}

interface AudioDeck {
  audio: HTMLAudioElement;
  hls: Hls | null;
  gainNode: GainNode | null;
  stream: ResolvedTrackStream | null;
  retriedWithoutCors: boolean;
  audioReactive: boolean;
  loading: boolean;
  maxObservedTime: number;
  listenedSeconds: number;
  lastTickTime: number | null;
  crossfadeRequested: boolean;
}

export class WaveAudioPlayer {
  private decks: [AudioDeck, AudioDeck];
  private activeIdx: 0 | 1 = 0;
  private fadingOutIdx: 0 | 1 | null = null;
  private fadeTimer: number | null = null;
  private fadeCleanupTimer: number | null = null;
  private fadeSeq = 0;
  private crossfadeSeconds = 0;
  private userPaused = false;

  private eqEngine: EqualizerAudioEngine | null = null;
  private eqSettings: EqualizerSettings = DEFAULT_EQ_SETTINGS;
  private normalizerEnabled = false;
  private boostMultiplier = 1;
  private callbacks: WaveAudioCallbacks;
  private activeObjectUrls = new Set<string>();
  private currentAbort: AbortController | null = null;
  private volume = 0.7;
  private muted = false;

  constructor(callbacks: WaveAudioCallbacks, initialEq: EqualizerSettings, initialVolume = 0.7) {
    this.callbacks = callbacks;
    this.eqSettings = initialEq;
    this.volume = Math.max(0, Math.min(1, initialVolume));

    this.decks = [this.createDeck(0), this.createDeck(1)];
    this.bindMediaSession();
  }

  get audio(): HTMLAudioElement {
    return this.decks[this.activeIdx].audio;
  }

  private get activeDeck(): AudioDeck {
    return this.decks[this.activeIdx];
  }

  private createDeck(index: 0 | 1): AudioDeck {
    const audio = document.createElement('audio');
    audio.setAttribute('data-ouwave-player', 'true');
    audio.setAttribute('data-ouwave-deck', String(index));
    audio.preload = 'auto';
    audio.volume = this.muted ? 0 : this.volume;
    audio.crossOrigin = 'anonymous';
    audio.style.display = 'none';
    document.documentElement.appendChild(audio);

    const deck: AudioDeck = {
      audio,
      hls: null,
      gainNode: null,
      stream: null,
      retriedWithoutCors: false,
      audioReactive: false,
      loading: false,
      maxObservedTime: 0,
      listenedSeconds: 0,
      lastTickTime: null,
      crossfadeRequested: false,
    };

    this.bindDeckEvents(deck, index);
    return deck;
  }

  setCrossfadeSeconds(seconds: number): void {
    const n = Number.isFinite(seconds) ? Math.round(seconds) : 0;
    this.crossfadeSeconds = n <= 0 ? 0 : n < 2 ? 2 : Math.min(8, n);
  }

  getCrossfadeSeconds(): number {
    return this.crossfadeSeconds;
  }

  isCrossfading(): boolean {
    return this.fadingOutIdx !== null;
  }

  private getDeckDuration(deck: AudioDeck): number {
    return Number.isFinite(deck.audio.duration) && deck.audio.duration > 0
      ? deck.audio.duration
      : (deck.stream?.track.duration ?? 0) / 1000;
  }

  private emitState(): void {
    const d = this.activeDeck;
    const duration = this.getDeckDuration(d);
    let buffered = 0;
    if (d.audio.buffered.length > 0 && duration > 0) {
      buffered = d.audio.buffered.end(d.audio.buffered.length - 1);
    }

    this.callbacks.onStateChange({
      playing: !d.audio.paused && !d.audio.ended,
      loading: d.loading,
      currentTime: d.audio.currentTime || 0,
      duration,
      buffered,
      audioReactive: d.audioReactive,
    });
  }

  private bindDeckEvents(deck: AudioDeck, index: 0 | 1): void {
    const isCurrent = () => this.activeIdx === index;

    deck.audio.addEventListener('play', () => {
      deck.lastTickTime = deck.audio.currentTime;
      if (isCurrent()) this.emitState();
    });
    deck.audio.addEventListener('pause', () => {
      deck.lastTickTime = null;
      if (isCurrent()) this.emitState();
    });
    deck.audio.addEventListener('waiting', () => {
      deck.loading = true;
      if (isCurrent()) this.emitState();
    });
    deck.audio.addEventListener('playing', () => {
      deck.loading = false;
      if (isCurrent()) this.emitState();
    });
    deck.audio.addEventListener('canplay', () => {
      deck.loading = false;
      if (isCurrent()) this.emitState();
    });
    deck.audio.addEventListener('timeupdate', () => {
      const nowT = deck.audio.currentTime;
      if (nowT > deck.maxObservedTime) deck.maxObservedTime = nowT;
      if (deck.lastTickTime !== null && !deck.audio.paused) {
        const dt = nowT - deck.lastTickTime;
        if (dt > 0 && dt < 2.5) {
          deck.listenedSeconds += dt;
        }
      }
      deck.lastTickTime = nowT;

      if (!isCurrent()) return;

      // Pre-buffer next track early (crossfadeSeconds + 4s) so the fade starts cleanly at EXACTLY crossfadeSeconds left!
      const duration = this.getDeckDuration(deck);
      if (
        !deck.crossfadeRequested &&
        this.fadingOutIdx === null &&
        !deck.audio.paused &&
        this.callbacks.onRequestCrossfade &&
        this.crossfadeSeconds >= 2 &&
        shouldTriggerCrossfade(nowT, duration, this.crossfadeSeconds + 4)
      ) {
        deck.crossfadeRequested = true;
        this.callbacks.onRequestCrossfade(this.crossfadeSeconds);
      }

      this.emitState();
    });
    deck.audio.addEventListener('ended', () => {
      deck.lastTickTime = null;
      if (!isCurrent()) {
        this.cleanupDeck(deck);
        return;
      }
      this.callbacks.onEnded();
    });
    deck.audio.addEventListener('error', () => {
      if (deck.stream && !deck.retriedWithoutCors) {
        deck.retriedWithoutCors = true;
        deck.audioReactive = false;
        void this.attachStreamToDeck(deck, deck.stream, true, true, isCurrent() ? 1 : 0);
        return;
      }
      deck.loading = false;
      if (isCurrent()) {
        this.emitState();
        this.callbacks.onError('Не удалось воспроизвести поток. Пробую следующий трек…');
      }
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
      // Ignore restricted environments
    }
  }

  private updateMediaMetadata(stream: ResolvedTrackStream): void {
    if (!('mediaSession' in navigator)) return;
    const art = stream.track.artwork_url || stream.track.user?.avatar_url || '';
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: stream.track.title,
        artist: stream.track.user?.username ?? 'SoundCloud',
        album: 'Моя волна',
        artwork: art ? [{ src: art, sizes: '100x100', type: 'image/jpeg' }] : [],
      });
    } catch {
      // Ignore metadata errors
    }
  }

  private applyDeckLevel(deck: AudioDeck, fadeLevel: number, immediate = false): void {
    const g = Math.max(0, Math.min(1, fadeLevel));
    const userVol = this.muted ? 0 : this.volume;
    if (deck.gainNode && this.eqEngine && deck.audioReactive) {
      deck.audio.volume = userVol;
      try {
        const now = this.eqEngine.context.currentTime;
        if (immediate) {
          deck.gainNode.gain.cancelScheduledValues(now);
          deck.gainNode.gain.setValueAtTime(g, now);
        } else {
          deck.gainNode.gain.setTargetAtTime(g, now, 0.015);
        }
      } catch {
        deck.gainNode.gain.value = g;
      }
    } else {
      deck.audio.volume = userVol * g;
    }
  }

  private ensureEqAttached(deck: AudioDeck, initialGain = 1): void {
    if (deck.retriedWithoutCors) {
      deck.audioReactive = false;
      return;
    }
    try {
      if (!this.eqEngine) {
        this.eqEngine = new EqualizerAudioEngine(this.eqSettings);
      }
      deck.gainNode = this.eqEngine.attachMediaElementWithGain(deck.audio, initialGain);
      this.eqEngine.applySettings(this.eqSettings);
      this.eqEngine.setNormalizerEnabled(this.normalizerEnabled);
      this.eqEngine.setBoostMultiplier(this.boostMultiplier);
      deck.audioReactive = true;
    } catch {
      deck.audioReactive = false;
    }
  }

  private cancelCrossfade(): void {
    this.fadeSeq += 1;
    if (this.fadeTimer !== null) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.fadeCleanupTimer !== null) {
      clearTimeout(this.fadeCleanupTimer);
      this.fadeCleanupTimer = null;
    }
    if (this.fadingOutIdx !== null) {
      this.cleanupDeck(this.decks[this.fadingOutIdx]);
      this.fadingOutIdx = null;
    }
    this.applyDeckLevel(this.activeDeck, 1, true);
  }

  updateEqSettings(settings: EqualizerSettings): void {
    this.eqSettings = settings;
    if (this.eqEngine) {
      this.eqEngine.applySettings(settings);
    }
  }

  updateAudioExtras(normalizerEnabled: boolean, boostMultiplier: number): void {
    this.normalizerEnabled = normalizerEnabled;
    this.boostMultiplier = Math.max(1, Math.min(5, Math.round(boostMultiplier || 1)));
    if (this.eqEngine) {
      this.eqEngine.setNormalizerEnabled(this.normalizerEnabled);
      this.eqEngine.setBoostMultiplier(this.boostMultiplier);
    }
  }

  getAudioBands(): { bass: number; mid: number; treble: number; beat: number } {
    if (!this.eqEngine || !this.activeDeck.audioReactive || this.activeDeck.audio.paused) {
      return { bass: 0, mid: 0, treble: 0, beat: 0 };
    }
    return this.eqEngine.getAudioBands();
  }

  getEnergyLevel(): number {
    if (!this.eqEngine || !this.activeDeck.audioReactive || this.activeDeck.audio.paused) return 0;
    return this.eqEngine.getEnergyLevel();
  }

  getListenedStats(): { listenedSeconds: number; durationSeconds: number; maxTime: number } {
    const d = this.activeDeck;
    return {
      listenedSeconds: d.listenedSeconds,
      durationSeconds: this.getDeckDuration(d),
      maxTime: d.maxObservedTime,
    };
  }

  getCurrentAbortSignal(): AbortSignal {
    this.currentAbort?.abort();
    this.currentAbort = new AbortController();
    return this.currentAbort.signal;
  }

  private cleanupDeck(deck: AudioDeck): void {
    if (deck.hls) {
      try {
        deck.hls.destroy();
      } catch {
        // Ignore
      }
      deck.hls = null;
    }
    try {
      deck.audio.pause();
      deck.audio.removeAttribute('src');
      deck.audio.load();
    } catch {
      // Ignore
    }
    deck.stream = null;
    deck.loading = false;
    deck.crossfadeRequested = false;
    deck.lastTickTime = null;
    deck.maxObservedTime = 0;
    deck.listenedSeconds = 0;
  }

  /** Strict memory cleanup before switching tracks */
  cleanupCurrentBuffer(): void {
    this.cancelCrossfade();
    this.cleanupDeck(this.decks[0]);
    this.cleanupDeck(this.decks[1]);

    for (const url of this.activeObjectUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore
      }
    }
    this.activeObjectUrls.clear();
  }

  private async attachStreamToDeck(
    deck: AudioDeck,
    stream: ResolvedTrackStream,
    autoplay: boolean,
    disableCors: boolean,
    initialGain: number,
  ): Promise<void> {
    this.cleanupDeck(deck);
    deck.stream = stream;
    deck.loading = true;
    deck.crossfadeRequested = false;

    if (!disableCors) {
      deck.retriedWithoutCors = false;
      deck.audio.crossOrigin = 'anonymous';
    } else {
      deck.audio.removeAttribute('crossorigin');
    }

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
      deck.hls = hls;

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !deck.retriedWithoutCors) {
          deck.retriedWithoutCors = true;
          deck.audioReactive = false;
          void this.attachStreamToDeck(deck, stream, autoplay, true, initialGain);
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else if (deck === this.activeDeck || this.fadingOutIdx !== null) {
          deck.loading = false;
          if (deck === this.activeDeck) {
            this.emitState();
            this.callbacks.onError('Ошибка HLS-потока. Переключаюсь дальше…');
          }
        }
      });

      hls.attachMedia(deck.audio);
      hls.loadSource(stream.streamUrl);
    } else {
      deck.audio.src = stream.streamUrl;
    }

    if (!disableCors && !deck.audio.hasAttribute('crossorigin')) {
      deck.audio.crossOrigin = 'anonymous';
    }

    if (!disableCors) {
      this.ensureEqAttached(deck, initialGain);
    }
    this.applyDeckLevel(deck, initialGain);

    if (autoplay) {
      this.userPaused = false;
      if (this.eqEngine) {
        await this.eqEngine.resume();
      }
      try {
        await deck.audio.play();
      } catch (err) {
        // Retry once in case Chromium transiently interrupted play() in a background tab
        const errName = err instanceof Error ? err.name : '';
        if (!this.userPaused && errName !== 'NotAllowedError') {
          await new Promise((r) => setTimeout(r, 180));
          try {
            if (!this.userPaused && deck === this.activeDeck) {
              await deck.audio.play();
              return;
            }
          } catch {
            // Fall through cleanly
          }
        }
        deck.loading = false;
        if (deck === this.activeDeck) {
          this.emitState();
          if (!this.userPaused && errName !== 'NotAllowedError') {
            this.callbacks.onError('Поток прервался в фоне. Переключаюсь дальше…');
          }
        }
      }
    }
  }

  async loadStream(
    stream: ResolvedTrackStream,
    autoplay = true,
    disableCors = false,
  ): Promise<void> {
    this.cleanupCurrentBuffer();
    this.updateMediaMetadata(stream);
    await this.attachStreamToDeck(this.activeDeck, stream, autoplay, disableCors, 1);
    this.emitState();
  }

  private waitForDeckReady(deck: AudioDeck, seq: number, timeoutMs = 4500): Promise<void> {
    if (deck.audio.readyState >= 2) return Promise.resolve();
    // Use native media events so Chromium background tab throttling while gaming never stalls crossfade!
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        deck.audio.removeEventListener('loadeddata', onEvent);
        deck.audio.removeEventListener('canplay', onEvent);
        deck.audio.removeEventListener('error', onEvent);
        resolve();
      };
      const onEvent = () => finish();
      const timer = window.setTimeout(finish, timeoutMs);
      deck.audio.addEventListener('loadeddata', onEvent, { once: true });
      deck.audio.addEventListener('canplay', onEvent, { once: true });
      deck.audio.addEventListener('error', onEvent, { once: true });
      if (seq !== this.fadeSeq) finish();
    });
  }

  private waitForOutgoingWindow(outgoing: AudioDeck, fadeSec: number, seq: number): Promise<void> {
    if (fadeSec < 1.5) return Promise.resolve();
    const check = (): boolean => {
      if (seq !== this.fadeSeq || outgoing.audio.paused || outgoing.audio.ended) return true;
      const dur = this.getDeckDuration(outgoing);
      return !Number.isFinite(dur) || dur <= 0 || dur - outgoing.audio.currentTime <= fadeSec + 0.15;
    };
    if (check()) return Promise.resolve();
    // Event-driven wait (timeupdate + ended) immune to background setInterval throttling!
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(fallbackTimer);
        outgoing.audio.removeEventListener('timeupdate', onTick);
        outgoing.audio.removeEventListener('ended', finish);
        outgoing.audio.removeEventListener('pause', finish);
        resolve();
      };
      const onTick = () => {
        if (check()) finish();
      };
      const dur = this.getDeckDuration(outgoing);
      const maxWaitMs = Number.isFinite(dur) && dur > 0
        ? Math.max(500, (dur - outgoing.audio.currentTime) * 1000)
        : 6000;
      const fallbackTimer = window.setTimeout(finish, maxWaitMs);
      outgoing.audio.addEventListener('timeupdate', onTick);
      outgoing.audio.addEventListener('ended', finish, { once: true });
      outgoing.audio.addEventListener('pause', finish, { once: true });
    });
  }

  private waitForDeckPlaying(deck: AudioDeck, seq: number, timeoutMs = 450): Promise<void> {
    if (!deck.audio.paused && deck.audio.currentTime > 0.005) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        deck.audio.removeEventListener('playing', finish);
        deck.audio.removeEventListener('timeupdate', onTime);
        resolve();
      };
      const onTime = () => {
        if (deck.audio.currentTime > 0.005 || seq !== this.fadeSeq) finish();
      };
      const timer = window.setTimeout(finish, timeoutMs);
      deck.audio.addEventListener('playing', finish, { once: true });
      deck.audio.addEventListener('timeupdate', onTime);
      if (seq !== this.fadeSeq) finish();
    });
  }

  /**
   * Studio-grade equal-power dual-deck crossfade:
   * 1. Pre-buffers incoming deck silently while outgoing plays uninterrupted at 1.0
   * 2. Waits until outgoing enters the exact [duration - fadeSeconds] window
   * 3. Starts incoming at gain=0 and ramps both decks with a 32-point cos/sin Web Audio curve
   *    (+ setInterval fallback for non-reactive CORS-fallback decks).
   */
  async crossfadeToStream(
    stream: ResolvedTrackStream,
    fadeSeconds: number,
    onFadeStart?: () => void,
  ): Promise<void> {
    const safeFade = Math.max(0, Math.min(8, fadeSeconds));
    const outgoingIdx = this.activeIdx;
    const outgoing = this.decks[outgoingIdx];

    if (safeFade < 0.1 || outgoing.audio.paused || !outgoing.stream) {
      onFadeStart?.();
      await this.loadStream(stream, true);
      return;
    }

    const seq = ++this.fadeSeq;
    if (this.fadeTimer !== null) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.fadingOutIdx !== null && this.fadingOutIdx !== outgoingIdx) {
      this.cleanupDeck(this.decks[this.fadingOutIdx]);
      this.fadingOutIdx = null;
    }

    const incomingIdx: 0 | 1 = outgoingIdx === 0 ? 1 : 0;
    const incoming = this.decks[incomingIdx];

    // 1. Pre-buffer incoming deck silently (paused, gain=0) while outgoing keeps playing at 1.0
    await this.attachStreamToDeck(incoming, stream, false, false, 0);
    await this.waitForDeckReady(incoming, seq, 4500);
    if (seq !== this.fadeSeq) return;

    // 2. For auto-crossfade, wait until outgoing actually reaches the final `safeFade` seconds
    await this.waitForOutgoingWindow(outgoing, safeFade, seq);
    if (seq !== this.fadeSeq) return;

    // 3. Start incoming silently and verify audio frames are actually advancing before fading
    if (this.userPaused) return;
    this.applyDeckLevel(incoming, 0, true);
    if (this.eqEngine) {
      await this.eqEngine.resume();
    }
    try {
      incoming.audio.currentTime = 0;
    } catch {
      // Ignore if seekable not ready
    }
    let playOk = false;
    try {
      await incoming.audio.play();
      playOk = true;
    } catch {
      // Retry once cleanly in background tab
      await new Promise((r) => setTimeout(r, 120));
      try {
        if (seq === this.fadeSeq && !this.userPaused) {
          await incoming.audio.play();
          playOk = true;
        }
      } catch {
        playOk = false;
      }
    }
    if (seq !== this.fadeSeq || this.userPaused) return;
    if (!playOk && incoming.audio.paused) {
      // Never kill outgoing into silence — advance cleanly via normal loadStream fallback!
      this.fadingOutIdx = null;
      this.activeIdx = incomingIdx;
      onFadeStart?.();
      await this.loadStream(stream, true, !incoming.audioReactive);
      return;
    }
    await this.waitForDeckPlaying(incoming, seq, 450);
    if (seq !== this.fadeSeq || this.userPaused) return;

    // 4. Switch active deck, notify UI, and run equal-power fade!
    const outEnded = outgoing.audio.ended || outgoing.audio.paused;
    const outRemaining = outEnded
      ? 0
      : Math.max(0.5, this.getDeckDuration(outgoing) - outgoing.audio.currentTime);
    const actualFadeSec = outEnded ? 0.65 : Math.min(safeFade, Math.max(0.8, outRemaining));

    this.activeIdx = incomingIdx;
    this.fadingOutIdx = outEnded ? null : outgoingIdx;
    onFadeStart?.();
    this.updateMediaMetadata(stream);
    this.emitState();

    // Schedule sample-accurate Web Audio curves on audio thread when decks are attached
    const { outgoing: outCurve, incoming: inCurve } = equalPowerCurve(32);
    if (this.eqEngine) {
      const now = this.eqEngine.context.currentTime;
      if (!outEnded && outgoing.gainNode && outgoing.audioReactive) {
        try {
          outgoing.gainNode.gain.cancelScheduledValues(now);
          outgoing.gainNode.gain.setValueCurveAtTime(outCurve, now, actualFadeSec);
        } catch {
          // JS interval fallback handles it below
        }
      }
      if (incoming.gainNode && incoming.audioReactive) {
        try {
          incoming.gainNode.gain.cancelScheduledValues(now);
          incoming.gainNode.gain.setValueCurveAtTime(inCurve, now, actualFadeSec);
        } catch {
          // JS interval fallback handles it below
        }
      }
    }

    const startedAt = Date.now();
    const durationMs = Math.max(250, actualFadeSec * 1000);
    const finishFade = () => {
      if (seq !== this.fadeSeq) return;
      if (this.fadeTimer !== null) {
        clearInterval(this.fadeTimer);
        this.fadeTimer = null;
      }
      if (this.fadeCleanupTimer !== null) {
        clearTimeout(this.fadeCleanupTimer);
        this.fadeCleanupTimer = null;
      }
      if (!outEnded) {
        this.cleanupDeck(outgoing);
      }
      this.fadingOutIdx = null;
      this.applyDeckLevel(incoming, 1, true);
      if (incoming.audio.paused && !this.userPaused) {
        void incoming.audio.play().catch(() => {});
      }
    };

    // Single timeout guarantees outgoing cleanup even if Chrome throttles setInterval in background games
    this.fadeCleanupTimer = window.setTimeout(finishFade, durationMs + 120);

    this.fadeTimer = window.setInterval(() => {
      if (seq !== this.fadeSeq) {
        if (this.fadeTimer !== null) {
          clearInterval(this.fadeTimer);
          this.fadeTimer = null;
        }
        return;
      }
      const elapsed = Date.now() - startedAt;
      const p = Math.min(1, elapsed / durationMs);
      const { outgoing: outGain, incoming: inGain } = equalPowerGains(p);
      // Drive non-reactive (CORS-fallback) decks smoothly via audio.volume
      if (!outEnded && !outgoing.audioReactive) {
        outgoing.audio.volume = (this.muted ? 0 : this.volume) * outGain;
      }
      if (!incoming.audioReactive) {
        incoming.audio.volume = (this.muted ? 0 : this.volume) * inGain;
      }

      if (p >= 1) {
        finishFade();
      }
    }, 35);
  }

  async play(): Promise<void> {
    this.userPaused = false;
    if (this.eqEngine) {
      await this.eqEngine.resume();
    }
    try {
      await this.activeDeck.audio.play();
    } catch {
      this.activeDeck.loading = false;
      this.emitState();
    }
  }

  pause(): void {
    this.userPaused = true;
    this.cancelCrossfade();
    this.activeDeck.audio.pause();
    this.emitState();
  }

  seekTo(targetSeconds: number): void {
    this.cancelCrossfade();
    const d = this.activeDeck;
    const prevTime = d.audio.currentTime || 0;
    const duration = Number.isFinite(d.audio.duration) ? d.audio.duration : 0;
    const clamped = duration > 0 ? Math.max(0, Math.min(duration, targetSeconds)) : Math.max(0, targetSeconds);

    const deltaBack = prevTime - clamped;
    d.audio.currentTime = clamped;
    d.lastTickTime = clamped;
    d.crossfadeRequested = false;
    this.emitState();

    if (deltaBack > 0) {
      this.callbacks.onSeekBack(deltaBack);
    }
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.volume = clamped;
    if (this.fadingOutIdx === null) {
      this.applyDeckLevel(this.activeDeck, 1);
    }
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.fadingOutIdx === null) {
      this.applyDeckLevel(this.activeDeck, 1);
    } else {
      this.decks[0].audio.muted = muted;
      this.decks[1].audio.muted = muted;
    }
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
    this.decks[0].audio.remove();
    this.decks[1].audio.remove();
  }
}
