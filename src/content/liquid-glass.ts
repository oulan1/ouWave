import type { SiteTheme } from './theme';

const SVG_ID = 'ouwave-lg-svg';
const STYLE_ID = 'ouwave-liquid-glass-style';
const FILTER_ID = 'ow-lg-filter';

export interface LiquidGlassParams {
  intensity: number; // 0..100
  refract: number;
  chroma: number;
  blurPx: number;
  saturate: number;
  brightness: number;
  fresnel: number;
  edgeHL: number;
  shadowAlpha: number;
  displacementScale: number;
}

/** Exact rounded-rect SDF ported from ybouane/liquidglass (src/shaders.ts). */
export function rrSDF(px: number, py: number, halfW: number, halfH: number, r: number): number {
  const qx = Math.abs(px) - halfW + r;
  const qy = Math.abs(py) - halfH + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(ox, oy) - r;
}

/** Exact half-circle bevel height field ported from ybouane/liquidglass (src/shaders.ts). */
export function bevelHeight(d: number, zR: number): number {
  if (d <= 0) return 0;
  if (d >= zR) return zR;
  return Math.sqrt(d * (2 * zR - d));
}

/** Maps a single 0..100 slider to all shader uniforms from ybouane/liquidglass defaults. */
export function computeLiquidGlassParams(rawIntensity: number): LiquidGlassParams {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(rawIntensity) ? rawIntensity : 0));
  const k = clamped / 100;
  return {
    intensity: clamped,
    refract: k * 0.69,
    chroma: k * 0.05,
    blurPx: k === 0 ? 0 : 2 + k * 14,
    saturate: 1 + k * 0.45,
    brightness: 1 + k * 0.06,
    fresnel: k * 1.0,
    edgeHL: k * 0.55,
    shadowAlpha: k * 0.3,
    displacementScale: k * 24,
  };
}

/**
 * Generates a 128x128 RGB displacement map encoding ybouane/liquidglass's biconvex dual-surface
 * refraction (ior = 1.5, entry + exit + throughRefr + subtle center pull).
 */
function buildDisplacementMapDataUrl(refract: number): string {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = size / 2;
  const radius = 28;
  const zR = 24;
  const eps = 2.0;
  const ior = 1.5;
  const refrPow = 1.0 - 1.0 / ior;

  for (let y = 0; y < size; y += 1) {
    const py = y - half + 0.5;
    for (let x = 0; x < size; x += 1) {
      const px = x - half + 0.5;
      const sdf = rrSDF(px, py, half - 1, half - 1, radius);
      const inside = Math.max(0, -sdf);
      const hC = bevelHeight(inside, zR);
      const idx = (y * size + x) * 4;

      if (inside <= 0) {
        data[idx] = 128;
        data[idx + 1] = 128;
        data[idx + 2] = 128;
        data[idx + 3] = 255;
        continue;
      }

      const hL = bevelHeight(Math.max(0, -rrSDF(px - eps, py, half - 1, half - 1, radius)), zR);
      const hR = bevelHeight(Math.max(0, -rrSDF(px + eps, py, half - 1, half - 1, radius)), zR);
      const hD = bevelHeight(Math.max(0, -rrSDF(px, py - eps, half - 1, half - 1, radius)), zR);
      const hU = bevelHeight(Math.max(0, -rrSDF(px, py + eps, half - 1, half - 1, radius)), zR);
      const gx = (hR - hL) / (2 * eps);
      const gy = (hU - hD) / (2 * eps);

      const thickness = hC * 2.0;
      const thickNorm = thickness / Math.max(zR * 2.0, 1.0);
      const depth = Math.min(1, inside / zR);
      const entry = 1 + 1 + thickNorm * 0.5;

      const dx = (gx * refrPow * entry * refract * 30 + (-px / half) * refract * 4 * depth) * 2.2;
      const dy = (gy * refrPow * entry * refract * 30 + (-py / half) * refract * 4 * depth) * 2.2;

      data[idx] = Math.max(0, Math.min(255, Math.round(128 + dx)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dy)));
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function buildSvgMarkup(dispUrl: string, params: LiquidGlassParams): string {
  const sG = Math.max(1, params.displacementScale);
  const caOffset = params.chroma * 12;
  const sR = sG * (1 + caOffset);
  const sB = sG * Math.max(0.2, 1 - caOffset);

  // Ported RGB chromatic aberration + displacement filter (zero cross-origin canvas tainting)
  return `<defs>
  <filter id="${FILTER_ID}" x="-8%" y="-8%" width="116%" height="116%" color-interpolation-filters="sRGB">
    <feImage href="${dispUrl}" x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="dispMap" />
    <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="${sR.toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="dispR" />
    <feColorMatrix in="dispR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="rOnly" />
    <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="${sG.toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="dispG" />
    <feColorMatrix in="dispG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="gOnly" />
    <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="${sB.toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="dispB" />
    <feColorMatrix in="dispB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="bOnly" />
    <feBlend in="rOnly" in2="gOnly" mode="screen" result="rg" />
    <feBlend in="rg" in2="bOnly" mode="screen" result="rgb" />
    <feGaussianBlur in="rgb" stdDeviation="${(params.blurPx * 0.22).toFixed(2)}" />
  </filter>
</defs>`;
}

function buildPageGlassCss(params: LiquidGlassParams, theme: SiteTheme, oled: boolean): string {
  const isLight = theme === 'light';
  const k = params.intensity / 100;
  const bgAlpha = isLight ? Math.max(0.46, 0.72 - k * 0.26) : oled ? Math.max(0.32, 0.62 - k * 0.28) : Math.max(0.36, 0.66 - k * 0.28);
  const bgRgb = isLight ? '255, 255, 255' : oled ? '0, 0, 0' : '18, 18, 22';
  const rimAlpha = (isLight ? 0.55 : 0.22) * (0.35 + k * 0.65);
  const topSpecAlpha = (isLight ? 0.92 : 0.34) * (0.35 + k * 0.65);
  const fresAlpha = (isLight ? 0.4 : 0.16) * params.fresnel;
  const shadow = `0 10px 32px rgba(0, 0, 0, ${(params.shadowAlpha * 1.15).toFixed(3)})`;
  const insetRim = `inset 0 1px 0 rgba(255, 255, 255, ${topSpecAlpha.toFixed(3)}), inset 0 -1px 0 rgba(255, 255, 255, ${(rimAlpha * 0.35).toFixed(3)}), inset 0 0 14px rgba(215, 232, 255, ${fresAlpha.toFixed(3)})`;
  const backdrop = `url(#${FILTER_ID}) blur(${params.blurPx.toFixed(1)}px) saturate(${params.saturate.toFixed(2)}) brightness(${params.brightness.toFixed(2)})`;
  const backdropSimple = `blur(${params.blurPx.toFixed(1)}px) saturate(${params.saturate.toFixed(2)}) brightness(${params.brightness.toFixed(2)})`;

  return `
    :root {
      --ow-lg-bg: rgba(${bgRgb}, ${bgAlpha.toFixed(3)});
      --ow-lg-border: rgba(255, 255, 255, ${(rimAlpha * (isLight ? 0.9 : 0.72)).toFixed(3)});
      --ow-lg-shadow: ${insetRim}, ${shadow};
      --ow-lg-backdrop: ${backdrop};
      --ow-lg-backdrop-simple: ${backdropSimple};
    }

    header.header,
    .header,
    .header__inner,
    .playControls,
    .playControls__bg,
    .playControls__inner {
      background: rgba(${bgRgb}, ${bgAlpha.toFixed(3)}) !important;
      backdrop-filter: ${backdropSimple} !important;
      -webkit-backdrop-filter: ${backdropSimple} !important;
      box-shadow: ${insetRim}, 0 6px 24px rgba(0, 0, 0, ${(params.shadowAlpha * 0.9).toFixed(3)}) !important;
    }

    .dropdownMenu,
    .dropdownContent,
    .headerMenu,
    .g-popup,
    .modal__modal,
    .queue,
    .queue__panel {
      background: rgba(${bgRgb}, ${Math.min(0.86, bgAlpha + 0.1).toFixed(3)}) !important;
      backdrop-filter: ${backdrop} !important;
      -webkit-backdrop-filter: ${backdrop} !important;
      border-color: rgba(255, 255, 255, ${(rimAlpha * 0.85).toFixed(3)}) !important;
      box-shadow: ${insetRim}, ${shadow} !important;
    }
  `;
}

/**
 * GPU-accelerated Liquid Glass controller porting ybouane/liquidglass refraction & Fresnel math
 * to Chromium SVG backdrop-filter so live cross-origin SoundCloud images work at 60 FPS with zero tainting.
 */
export class LiquidGlassController {
  private intensity = 0;
  private theme: SiteTheme = 'dark';
  private oled = false;
  private cachedDispUrl = '';
  private cachedDispIntensity = -1;

  setState(intensity: number, theme: SiteTheme, oled: boolean): void {
    const nextInt = Math.max(0, Math.min(100, Math.round(intensity)));
    if (
      this.intensity === nextInt &&
      this.theme === theme &&
      this.oled === oled &&
      (nextInt === 0 || Boolean(document.getElementById(STYLE_ID)))
    ) {
      return;
    }
    this.intensity = nextInt;
    this.theme = theme;
    this.oled = oled;
    this.apply();
  }

  private apply(): void {
    if (this.intensity <= 0) {
      document.getElementById(SVG_ID)?.remove();
      document.getElementById(STYLE_ID)?.remove();
      return;
    }

    const params = computeLiquidGlassParams(this.intensity);
    if (!this.cachedDispUrl || Math.abs(this.cachedDispIntensity - this.intensity) >= 3) {
      this.cachedDispUrl = buildDisplacementMapDataUrl(params.refract);
      this.cachedDispIntensity = this.intensity;
    }

    if (this.cachedDispUrl) {
      let svg = document.getElementById(SVG_ID) as SVGSVGElement | null;
      if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.id = SVG_ID;
        svg.setAttribute('width', '0');
        svg.setAttribute('height', '0');
        svg.setAttribute('aria-hidden', 'true');
        svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;';
        (document.body || document.documentElement).appendChild(svg);
      }
      svg.innerHTML = buildSvgMarkup(this.cachedDispUrl, params);
    }

    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = buildPageGlassCss(params, this.theme, this.oled);
  }
}
