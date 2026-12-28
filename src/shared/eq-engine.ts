import { EQ_FREQUENCIES, clampDb } from './eq-presets';
import type { EqualizerSettings } from './types';

export function dbToLinearGain(db: number): number {
  return Math.pow(10, clampDb(db) / 20);
}

/**
 * Shared 10-band Web Audio API Equalizer chain:
 * source -> lowshelf(32Hz) -> peaking x8 -> highshelf(16kHz) -> GainNode(preamp) -> DynamicsCompressorNode(soft limiter) -> optional AnalyserNode -> destination
 */
export class EqualizerAudioEngine {
  readonly context: AudioContext;
  readonly filters: BiquadFilterNode[];
  readonly preampGain: GainNode;
  readonly limiter: DynamicsCompressorNode;
  readonly analyser: AnalyserNode;

  private connectedSources = new WeakSet<HTMLMediaElement>();
  private mediaNodes = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private currentSettings: EqualizerSettings;

  constructor(initialSettings: EqualizerSettings, existingContext?: AudioContext) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.context = existingContext ?? new AudioCtx();
    this.currentSettings = initialSettings;

    this.filters = EQ_FREQUENCIES.map((freq, idx) => {
      const node = this.context.createBiquadFilter();
      node.frequency.value = freq;
      if (idx === 0) {
        node.type = 'lowshelf';
      } else if (idx === EQ_FREQUENCIES.length - 1) {
        node.type = 'highshelf';
      } else {
        node.type = 'peaking';
        node.Q.value = 1.41;
      }
      node.gain.value = 0;
      return node;
    });

    this.preampGain = this.context.createGain();
    this.preampGain.gain.value = 1;

    // Soft brickwall-ish limiter to prevent clipping on boosted bass
    this.limiter = this.context.createDynamicsCompressor();
    this.limiter.threshold.value = -1;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.15;

    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 128;
    this.analyser.smoothingTimeConstant = 0.78;

    // Wire chain
    for (let i = 0; i < this.filters.length - 1; i += 1) {
      this.filters[i].connect(this.filters[i + 1]);
    }
    this.filters[this.filters.length - 1].connect(this.preampGain);
    this.preampGain.connect(this.limiter);
    this.limiter.connect(this.analyser);
    this.analyser.connect(this.context.destination);

    this.applySettings(initialSettings, true);
  }

  attachMediaElement(el: HTMLMediaElement): MediaElementAudioSourceNode {
    if (this.connectedSources.has(el)) {
      return this.mediaNodes.get(el)!;
    }
    const source = this.context.createMediaElementSource(el);
    source.connect(this.filters[0]);
    this.connectedSources.add(el);
    this.mediaNodes.set(el, source);
    return source;
  }

  isAttached(el: HTMLMediaElement): boolean {
    return this.connectedSources.has(el);
  }

  async resume(): Promise<void> {
    if (this.context.state === 'suspended') {
      try {
        await this.context.resume();
      } catch {
        // Autoplay policy may prevent resume until user gesture
      }
    }
  }

  applySettings(settings: EqualizerSettings, immediate = false): void {
    this.currentSettings = settings;
    const now = this.context.currentTime;
    const tc = 0.015; // click-free ramp

    this.filters.forEach((filter, idx) => {
      const targetGain = settings.enabled ? clampDb(settings.bands[idx] ?? 0) : 0;
      if (immediate) {
        filter.gain.setValueAtTime(targetGain, now);
      } else {
        filter.gain.cancelScheduledValues(now);
        filter.gain.setTargetAtTime(targetGain, now, tc);
      }
    });

    const targetPreamp = settings.enabled ? dbToLinearGain(settings.preamp) : 1;
    if (immediate) {
      this.preampGain.gain.setValueAtTime(targetPreamp, now);
    } else {
      this.preampGain.gain.cancelScheduledValues(now);
      this.preampGain.gain.setTargetAtTime(targetPreamp, now, tc);
    }
  }

  getSettings(): EqualizerSettings {
    return this.currentSettings;
  }

  getEnergyLevel(): number {
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    let sum = 0;
    const bins = Math.min(20, data.length);
    for (let i = 0; i < bins; i += 1) {
      sum += data[i];
    }
    return bins > 0 ? sum / (bins * 255) : 0;
  }

  async destroy(): Promise<void> {
    try {
      await this.context.close();
    } catch {
      // Ignore already closed
    }
  }
}
