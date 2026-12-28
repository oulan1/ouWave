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
  readonly dryGain: GainNode;
  readonly wetGain: GainNode;
  readonly convolver: ConvolverNode;
  readonly analyser: AnalyserNode;

  private connectedSources = new WeakSet<HTMLMediaElement>();
  private mediaNodes = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private currentSettings: EqualizerSettings;
  private freqData: Uint8Array<ArrayBuffer>;
  private smoothBass = 0;
  private smoothMid = 0;
  private smoothTreble = 0;
  private bassAvg = 0.08;
  private beatLevel = 0;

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

    // Procedural stereo impulse response for Slowed + Reverb (zero external files!)
    this.convolver = this.context.createConvolver();
    this.convolver.buffer = this.createReverbImpulse(2.6, 2.8);
    this.dryGain = this.context.createGain();
    this.dryGain.gain.value = 1;
    this.wetGain = this.context.createGain();
    this.wetGain.gain.value = 0;

    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.86;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

    // Wire chain: filters -> preamp -> limiter -> (dry + convolver wet) -> analyser -> destination
    for (let i = 0; i < this.filters.length - 1; i += 1) {
      this.filters[i].connect(this.filters[i + 1]);
    }
    this.filters[this.filters.length - 1].connect(this.preampGain);
    this.preampGain.connect(this.limiter);
    this.limiter.connect(this.dryGain);
    this.limiter.connect(this.convolver);
    this.convolver.connect(this.wetGain);
    this.dryGain.connect(this.analyser);
    this.wetGain.connect(this.analyser);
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

  private createReverbImpulse(durationSec: number, decay: number): AudioBuffer {
    const rate = this.context.sampleRate;
    const length = Math.max(1, Math.floor(rate * durationSec));
    const impulse = this.context.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i += 1) {
        const env = Math.pow(1 - i / length, decay);
        data[i] = (Math.random() * 2 - 1) * env * 0.65;
      }
    }
    return impulse;
  }

  setReverbMix(mix: number): void {
    const clamped = Math.max(0, Math.min(0.6, mix));
    const now = this.context.currentTime;
    this.wetGain.gain.cancelScheduledValues(now);
    this.dryGain.gain.cancelScheduledValues(now);
    this.wetGain.gain.setTargetAtTime(clamped, now, 0.03);
    this.dryGain.gain.setTargetAtTime(1 - clamped * 0.32, now, 0.03);
  }

  getSettings(): EqualizerSettings {
    return this.currentSettings;
  }

  getAudioBands(): { bass: number; mid: number; treble: number; beat: number } {
    this.analyser.getByteFrequencyData(this.freqData);
    const len = this.freqData.length;
    if (len === 0) return { bass: 0, mid: 0, treble: 0, beat: 0 };

    const avg = (start: number, end: number): number => {
      const s = Math.max(0, start);
      const e = Math.min(len, end);
      if (e <= s) return 0;
      let sum = 0;
      for (let i = s; i < e; i += 1) sum += this.freqData[i];
      return sum / ((e - s) * 255);
    };

    const rawBass = avg(1, 6);
    const rawMid = avg(6, 22);
    const rawTreble = avg(22, 48);

    // Smooth low/mid/high energy so the wave breathes calmly in rhythm
    this.smoothBass += (rawBass - this.smoothBass) * 0.16;
    this.smoothMid += (rawMid - this.smoothMid) * 0.12;
    this.smoothTreble += (rawTreble - this.smoothTreble) * 0.1;

    // Adaptive rolling-average kick/beat detector with silky decay
    this.bassAvg += (rawBass - this.bassAvg) * 0.035;
    if (rawBass > this.bassAvg * 1.16 && rawBass > 0.16) {
      const intensity = Math.min(1, (rawBass - this.bassAvg) * 2.8);
      if (intensity > this.beatLevel) this.beatLevel = intensity;
    } else {
      this.beatLevel *= 0.91;
    }

    return {
      bass: this.smoothBass,
      mid: this.smoothMid,
      treble: this.smoothTreble,
      beat: this.beatLevel,
    };
  }

  getEnergyLevel(): number {
    const b = this.getAudioBands();
    return Math.min(1, b.bass * 0.65 + b.mid * 0.35);
  }

  async destroy(): Promise<void> {
    try {
      await this.context.close();
    } catch {
      // Ignore already closed
    }
  }
}
