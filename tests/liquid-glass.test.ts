import { describe, expect, it } from 'vitest';
import {
  bevelHeight,
  computeLiquidGlassParams,
  rrSDF,
} from '../src/content/liquid-glass';
import {
  DEFAULT_LIQUID_GLASS_CONFIG,
  sanitizeLiquidGlassConfig,
  sanitizeLiquidGlassIntensity,
} from '../src/shared/storage';

describe('Liquid Glass math port (ybouane/liquidglass)', () => {
  it('computes rounded-rect SDF accurately inside, on edge, and outside', () => {
    expect(rrSDF(0, 0, 50, 50, 10)).toBeLessThan(0);
    expect(rrSDF(50, 0, 50, 50, 10)).toBeCloseTo(0, 5);
    expect(rrSDF(60, 0, 50, 50, 10)).toBeCloseTo(10, 5);
  });

  it('computes half-circle bevel height field accurately', () => {
    expect(bevelHeight(-2, 24)).toBe(0);
    expect(bevelHeight(0, 24)).toBe(0);
    expect(bevelHeight(24, 24)).toBe(24);
    expect(bevelHeight(40, 24)).toBe(24);
    expect(bevelHeight(12, 24)).toBeCloseTo(Math.sqrt(12 * 36), 5);
  });

  it('scales refraction, chroma, blur, fresnel, and shadow from a single 0..100 slider', () => {
    const off = computeLiquidGlassParams(0);
    expect(off.refract).toBe(0);
    expect(off.blurPx).toBe(0);
    expect(off.chroma).toBe(0);

    const max = computeLiquidGlassParams(100);
    expect(max.refract).toBeCloseTo(0.69, 4);
    expect(max.chroma).toBeCloseTo(0.05, 4);
    expect(max.fresnel).toBeCloseTo(1.0, 4);
    expect(max.blurPx).toBeCloseTo(16, 4);

    expect(sanitizeLiquidGlassIntensity(-10)).toBe(0);
    expect(sanitizeLiquidGlassIntensity(42.6)).toBe(43);
    expect(sanitizeLiquidGlassIntensity(150)).toBe(100);
  });

  it('allows turning off white edge glow, top specular, and shadows completely via full config', () => {
    const cfg = sanitizeLiquidGlassConfig({
      ...DEFAULT_LIQUID_GLASS_CONFIG,
      intensity: 100,
      edgeHighlight: 0,
      topSpecular: 0,
      shadowOpacity: 0,
      refraction: 2.5,
      blurPx: 40,
    });
    expect(cfg.edgeHighlight).toBe(0);
    expect(cfg.topSpecular).toBe(0);
    expect(cfg.shadowOpacity).toBe(0);
    expect(cfg.refraction).toBe(1.5);
    expect(cfg.blurPx).toBe(32);

    const p = computeLiquidGlassParams(cfg);
    expect(p.edgeHL).toBe(0);
    expect(p.fresnel).toBe(0);
    expect(p.topSpecular).toBe(0);
    expect(p.shadowAlpha).toBe(0);
  });
});
