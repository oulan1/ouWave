import { describe, expect, it } from 'vitest';
import { clampBoostMultiplier, computeNormalizerGain } from '../src/shared/eq-engine';
import { sanitizeBoostMultiplier } from '../src/shared/storage';

describe('audio normalizer and experimental volume boost', () => {
  it('clamps experimental boost multiplier to 1..5', () => {
    expect(clampBoostMultiplier(0)).toBe(1);
    expect(clampBoostMultiplier(-3)).toBe(1);
    expect(clampBoostMultiplier(2.4)).toBe(2);
    expect(clampBoostMultiplier(5)).toBe(5);
    expect(clampBoostMultiplier(99)).toBe(5);
    expect(clampBoostMultiplier(Number.NaN)).toBe(1);
    expect(sanitizeBoostMultiplier('4')).toBe(1);
    expect(sanitizeBoostMultiplier(4)).toBe(4);
    expect(sanitizeBoostMultiplier(12)).toBe(5);
  });

  it('computes safe ReplayGain-style normalizer makeup gain and ignores silence', () => {
    expect(computeNormalizerGain(0)).toBeNull();
    expect(computeNormalizerGain(0.005)).toBeNull();
    // Quiet track (~0.08 RMS) is boosted gently toward 0.20 RMS
    expect(computeNormalizerGain(0.08)).toBeCloseTo(2.5, 2);
    // Moderately quiet track (~0.10 RMS) -> 2.0x
    expect(computeNormalizerGain(0.1)).toBeCloseTo(2.0, 2);
    // Already target loudness (0.20 RMS) -> 1.0x
    expect(computeNormalizerGain(0.2)).toBeCloseTo(1.0, 2);
    // Very loud track (0.80 RMS) -> attenuated down to 0.35x floor
    expect(computeNormalizerGain(0.8)).toBeCloseTo(0.35, 2);
  });
});
