import { EqualizerAudioEngine } from '../shared/eq-engine';
import { DEFAULT_EQ_SETTINGS } from '../shared/eq-presets';
import type { EqualizerSettings, NativeEqStatus } from '../shared/types';

/**
 * Hooks SoundCloud's native playback in MAIN world (both top frame and webiIframe):
 * 1. MSE blob: / same-origin / CORS-enabled <audio> elements via MediaElementAudioSourceNode
 * 2. Progressive *.sndcdn.com / *.soundcloud.cloud <audio> elements with automatic
 *    error recovery (never causes silent audio!)
 * 3. Direct Web Audio API streams (?crossfade=true) via AudioNode.prototype.connect
 */
export class NativeEqBridge {
  private engine: EqualizerAudioEngine | null = null;
  private ctxEngines = new WeakMap<AudioContext, EqualizerAudioEngine>();
  private allCtxEngines = new Set<EqualizerAudioEngine>();
  private internalNodes = new WeakSet<AudioNode>();
  private isConstructingEq = false;
  private settings: EqualizerSettings = DEFAULT_EQ_SETTINGS;
  private normalizerEnabled = false;
  private boostMultiplier = 1;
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

  private registerInternalNodes(eng: EqualizerAudioEngine): void {
    for (const f of eng.filters) this.internalNodes.add(f);
    this.internalNodes.add(eng.preampGain);
    this.internalNodes.add(eng.normAnalyser);
    this.internalNodes.add(eng.normalizerComp);
    this.internalNodes.add(eng.normalizerGain);
    this.internalNodes.add(eng.limiter);
    this.internalNodes.add(eng.boostGain);
    this.internalNodes.add(eng.softClipper);
    this.internalNodes.add(eng.analyser);
  }

  private applyExtrasToEngine(eng: EqualizerAudioEngine): void {
    eng.setNormalizerEnabled(this.normalizerEnabled);
    eng.setBoostMultiplier(this.boostMultiplier);
  }

  private getOrCreateContextEngine(ctx: AudioContext): EqualizerAudioEngine | null {
    const existing = this.ctxEngines.get(ctx);
    if (existing) return existing;
    try {
      this.isConstructingEq = true;
      const eng = new EqualizerAudioEngine(this.settings, ctx);
      this.registerInternalNodes(eng);
      this.applyExtrasToEngine(eng);
      this.ctxEngines.set(ctx, eng);
      this.allCtxEngines.add(eng);
      return eng;
    } catch {
      return null;
    } finally {
      this.isConstructingEq = false;
    }
  }

  install(): void {
    if (this.installed) return;
    this.installed = true;
    const self = this;

    // 1. Patch HTMLMediaElement.prototype.play for detached <audio> discovery & safe EQ attach
    // (Do NOT mutate crossOrigin in the src setter, as strict CDN streams may fail to load!)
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
        void self.tryAttachIfSafe(this);
      }
      return origPlay.call(this);
    };

    // 3. Patch AudioNode.prototype.connect to route SC's Web Audio crossfade engine through the EQ
    if (typeof AudioNode !== 'undefined' && typeof AudioDestinationNode !== 'undefined') {
      const origConnect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function patchedConnect(
        this: AudioNode,
        destinationNode: AudioNode | AudioParam,
        outputIndex?: number,
        inputIndex?: number,
      ): unknown {
        if (
          !self.isConstructingEq &&
          !self.internalNodes.has(this) &&
          destinationNode instanceof AudioDestinationNode &&
          typeof AudioContext !== 'undefined' &&
          this.context instanceof AudioContext &&
          destinationNode === this.context.destination
        ) {
          const eng = self.getOrCreateContextEngine(this.context);
          if (eng) {
            try {
              eng.applySettings(self.settings);
              self.setStatus('connected');
              return (origConnect as Function).call(this, eng.filters[0], outputIndex ?? 0, 0);
            } catch {
              // Fall back directly to original destination so audio never breaks
            }
          }
        }
        return (origConnect as Function).call(
          this,
          destinationNode,
          ...(outputIndex !== undefined ? [outputIndex] : []),
          ...(inputIndex !== undefined ? [inputIndex] : []),
        );
      } as typeof AudioNode.prototype.connect;
    }
  }

  private bindPlayStateEvents(el: HTMLAudioElement): void {
    if (this.boundTimeEls.has(el)) return;
    this.boundTimeEls.add(el);
    let lastEmit = 0;
    const emit = (ended: boolean, force = false) => {
      if (!this.onPlayState) return;
      const now = Date.now();
      if (!force && now - lastEmit < 1000) return;
      lastEmit = now;
      this.onPlayState({
        playing: !el.paused && !el.ended,
        currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
        duration: Number.isFinite(el.duration) ? el.duration : 0,
        ended,
      });
    };
    const retryAttach = () => {
      if (!this.hookedElements.has(el) && !this.skippedElements.has(el)) {
        void this.tryAttachIfSafe(el);
      }
    };
    el.addEventListener('timeupdate', () => emit(false, false));
    el.addEventListener('ended', () => emit(true, true));
    el.addEventListener('pause', () => emit(false, true));
    el.addEventListener('play', () => {
      retryAttach();
      emit(false, true);
    });
    el.addEventListener('playing', () => {
      retryAttach();
      // Only pause «Моя волна» when native SC audio actually plays audible media (never on silent probes/empty src/short chimes)
      const src = el.currentSrc || el.src || '';
      const dur = el.duration;
      const isShortProbe = Number.isFinite(dur) && dur > 0 && dur < 3;
      if (
        !el.muted &&
        el.volume > 0.01 &&
        el.readyState >= 2 &&
        Boolean(src) &&
        !src.startsWith('data:') &&
        !isShortProbe
      ) {
        this.onNativePlay();
      }
      emit(false, true);
    });
    el.addEventListener('loadedmetadata', retryAttach);
    el.addEventListener('canplay', retryAttach);
  }

  updateSettings(settings: EqualizerSettings): void {
    this.settings = settings;
    if (this.engine) {
      this.engine.applySettings(settings);
    }
    for (const eng of this.allCtxEngines) {
      if (eng.context.state === 'closed') {
        this.allCtxEngines.delete(eng);
        continue;
      }
      eng.applySettings(settings);
    }
    if (settings.enabled || this.normalizerEnabled || this.boostMultiplier > 1) {
      for (const el of this.knownElements) {
        if (!el.paused || el.readyState > 0) {
          void this.tryAttachIfSafe(el);
        }
      }
    }
  }

  updateAudioExtras(normalizerEnabled: boolean, boostMultiplier: number): void {
    this.normalizerEnabled = normalizerEnabled;
    this.boostMultiplier = Math.max(1, Math.min(5, Math.round(boostMultiplier || 1)));
    if (this.engine) {
      this.applyExtrasToEngine(this.engine);
    }
    for (const eng of this.allCtxEngines) {
      if (eng.context.state === 'closed') {
        this.allCtxEngines.delete(eng);
        continue;
      }
      this.applyExtrasToEngine(eng);
    }
    if (this.normalizerEnabled || this.boostMultiplier > 1) {
      for (const el of this.knownElements) {
        if (!el.paused || el.readyState > 0) {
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
    for (const el of this.knownElements) {
      if (!el.paused) {
        try {
          el.pause();
        } catch {
          // Ignore
        }
      }
    }
    const playingBtn = document.querySelector<HTMLButtonElement>('.playControls .playControl.playing');
    // CRITICAL: never click the bottom bar button while «Моя волна» owns it (that self-pauses Wave!)
    if (playingBtn && !playingBtn.closest('[data-ouwave-wave-bar="true"]')) {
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
    if (src.startsWith('blob:') || src.startsWith('data:')) return true;

    try {
      const parsed = new URL(src, location.origin);
      if (parsed.origin === location.origin) return true;
      if (el.crossOrigin === 'anonymous' || el.crossOrigin === 'use-credentials') {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  private async tryAttachIfSafe(el: HTMLAudioElement): Promise<void> {
    if (!this.settings.enabled && !this.normalizerEnabled && this.boostMultiplier <= 1 && !this.engine) {
      return;
    }
    if (this.hookedElements.has(el)) {
      if (this.engine) {
        await this.engine.resume();
        this.engine.applySettings(this.settings);
        this.applyExtrasToEngine(this.engine);
      }
      this.setStatus('connected');
      return;
    }
    if (this.skippedElements.has(el)) {
      return;
    }

    const src = el.currentSrc || el.src || '';
    if (!src) {
      // Wait for loadedmetadata / playing when src is assigned asynchronously
      return;
    }

    if (!this.isCorsSafeForMediaElement(el)) {
      this.setStatus('cors-blocked');
      return;
    }

    try {
      if (!this.engine) {
        this.isConstructingEq = true;
        try {
          this.engine = new EqualizerAudioEngine(this.settings);
          this.registerInternalNodes(this.engine);
        } finally {
          this.isConstructingEq = false;
        }
      }
      this.engine.attachMediaElement(el);
      this.hookedElements.add(el);
      await this.engine.resume();
      this.engine.applySettings(this.settings);
      this.applyExtrasToEngine(this.engine);
      this.setStatus('connected');
    } catch {
      this.skippedElements.add(el);
      this.setStatus('cors-blocked');
    }
  }
}
