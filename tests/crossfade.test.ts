import { describe, expect, it } from 'vitest';
import {
  equalPowerCurve,
  equalPowerGains,
  shouldTriggerCrossfade,
} from '../src/content/wave/audio-engine';
import { sanitizeCrossfadeSeconds } from '../src/shared/storage';

describe('crossfade engine math', () => {
  it('computes equal-power cos/sin curves with constant perceived energy', () => {
    const start = equalPowerGains(0);
    expect(start.outgoing).toBeCloseTo(1, 5);
    expect(start.incoming).toBeCloseTo(0, 5);

    const mid = equalPowerGains(0.5);
    expect(mid.outgoing * mid.outgoing + mid.incoming * mid.incoming).toBeCloseTo(1, 5);

    const end = equalPowerGains(1);
    expect(end.outgoing).toBeCloseTo(0, 5);
    expect(end.incoming).toBeCloseTo(1, 5);

    const curve = equalPowerCurve(32);
    expect(curve.outgoing.length).toBe(32);
    expect(curve.incoming.length).toBe(32);
    expect(curve.outgoing[0]).toBeCloseTo(1, 5);
    expect(curve.incoming[0]).toBeCloseTo(0, 5);
    expect(curve.outgoing[31]).toBeCloseTo(0, 5);
    expect(curve.incoming[31]).toBeCloseTo(1, 5);
  });

  it('sanitizes crossfade duration cleanly to 0 or 2..8s', () => {
    expect(sanitizeCrossfadeSeconds(0)).toBe(0);
    expect(sanitizeCrossfadeSeconds(-3)).toBe(0);
    expect(sanitizeCrossfadeSeconds(1)).toBe(2);
    expect(sanitizeCrossfadeSeconds(4.4)).toBe(4);
    expect(sanitizeCrossfadeSeconds(15)).toBe(8);
  });

  it('triggers crossfade only when track is long enough and remaining time enters window', () => {
    expect(shouldTriggerCrossfade(100, 180, 0)).toBe(false);
    expect(shouldTriggerCrossfade(170, 180, 5)).toBe(false);
    expect(shouldTriggerCrossfade(176, 180, 5)).toBe(true);
    expect(shouldTriggerCrossfade(179.9, 180, 5)).toBe(false);
    // Too short track for 8s fade
    expect(shouldTriggerCrossfade(10, 15, 8)).toBe(false);
  });
});
