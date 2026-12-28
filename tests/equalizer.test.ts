import { describe, expect, it } from 'vitest';
import {
  BUILTIN_EQ_PRESETS,
  DEFAULT_EQ_SETTINGS,
  applyPresetToSettings,
  clampDb,
  normalizeBands,
} from '../src/shared/eq-presets';

describe('equalizer presets and clamping', () => {
  it('clamps band and preamp gains strictly to [-12, +12]', () => {
    expect(clampDb(-25)).toBe(-12);
    expect(clampDb(18.7)).toBe(12);
    expect(clampDb(Number.NaN)).toBe(0);
    expect(clampDb(4.5)).toBe(4.5);

    const clamped = normalizeBands([-50, -12, 0, 12, 99]);
    expect(clamped).toHaveLength(10);
    expect(clamped[0]).toBe(-12);
    expect(clamped[4]).toBe(12);
    expect(clamped[9]).toBe(0);
  });

  it('applies presets cleanly with all gains inside [-12, +12]', () => {
    const phonk = BUILTIN_EQ_PRESETS.find((p) => p.id === 'phonk-hard')!;
    expect(phonk).toBeDefined();

    const updated = applyPresetToSettings(DEFAULT_EQ_SETTINGS, phonk);
    expect(updated.activePresetId).toBe('phonk-hard');
    expect(updated.bands).toEqual(phonk.bands);
    expect(updated.preamp).toBe(phonk.preamp);

    for (const preset of BUILTIN_EQ_PRESETS) {
      expect(preset.bands).toHaveLength(10);
      expect(preset.preamp).toBeGreaterThanOrEqual(-12);
      expect(preset.preamp).toBeLessThanOrEqual(12);
      for (const b of preset.bands) {
        expect(b).toBeGreaterThanOrEqual(-12);
        expect(b).toBeLessThanOrEqual(12);
      }
    }
  });
});
