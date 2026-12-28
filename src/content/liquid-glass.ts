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

      const dx = (gx * refrPow * entry * refract * 30 + (-px / half) * refract * 4 * depth) * 3.0;
      const dy = (gy * refrPow * entry * refract * 30 + (-py / half) * refract * 4 * depth) * 3.0;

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
  const sG = Math.max(2, params.displacementScale * 1.45);
  const caOffset = params.chroma * 16;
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

  // noticeably more translucent glass surfaces so artwork & feed shine right through
  const bgAlpha = isLight
    ? Math.max(0.26, 0.56 - k * 0.28)
    : oled
      ? Math.max(0.16, 0.42 - k * 0.24)
      : Math.max(0.18, 0.46 - k * 0.26);
  const cardAlpha = isLight
    ? Math.max(0.22, 0.48 - k * 0.24)
    : oled
      ? Math.max(0.14, 0.34 - k * 0.18)
      : Math.max(0.16, 0.38 - k * 0.2);
  const bgRgb = isLight ? '255, 255, 255' : oled ? '0, 0, 0' : '20, 20, 26';

  const rimAlpha = (isLight ? 0.72 : 0.34) * (0.4 + k * 0.6);
  const topSpecAlpha = (isLight ? 0.96 : 0.48) * (0.4 + k * 0.6);
  const bottomShadeAlpha = isLight ? 0.1 : 0.32;
  const fresAlpha = (isLight ? 0.46 : 0.22) * params.fresnel;
  const btnAlpha = isLight ? Math.max(0.28, 0.52 - k * 0.2) : Math.max(0.16, 0.34 - k * 0.14);

  const shadow = `0 12px 36px rgba(0, 0, 0, ${(0.18 + params.shadowAlpha * 1.15).toFixed(3)})`;
  const insetRim =
    `inset 0 1px 0 rgba(255, 255, 255, ${topSpecAlpha.toFixed(3)}), ` +
    `inset 0 -1px 0 rgba(255, 255, 255, ${(rimAlpha * 0.38).toFixed(3)}), ` +
    `inset 0 0 18px rgba(210, 232, 255, ${fresAlpha.toFixed(3)})`;
  const btnGlassBg = isLight
    ? `linear-gradient(180deg, rgba(255, 255, 255, ${(btnAlpha + 0.26).toFixed(3)}) 0%, rgba(245, 247, 255, ${btnAlpha.toFixed(3)}) 55%, rgba(255, 255, 255, ${(btnAlpha + 0.14).toFixed(3)}) 100%)`
    : `linear-gradient(180deg, rgba(255, 255, 255, ${(0.16 + k * 0.1).toFixed(3)}) 0%, rgba(${bgRgb}, ${btnAlpha.toFixed(3)}) 52%, rgba(255, 255, 255, ${(0.07 + k * 0.06).toFixed(3)}) 100%)`;
  const btnShadow =
    `inset 0 1.2px 0 rgba(255, 255, 255, ${(topSpecAlpha * 0.95).toFixed(3)}), ` +
    `inset 0 -2px 5px rgba(0, 0, 0, ${bottomShadeAlpha.toFixed(3)}), ` +
    `inset 0 0 10px rgba(215, 235, 255, ${(fresAlpha * 0.85).toFixed(3)}), ` +
    `0 4px 12px rgba(0, 0, 0, ${(0.18 + k * 0.16).toFixed(3)})`;
  const btnShadowHover =
    `inset 0 1.5px 0 rgba(255, 255, 255, ${Math.min(1, topSpecAlpha * 1.15).toFixed(3)}), ` +
    `inset 0 -2px 6px rgba(0, 0, 0, ${bottomShadeAlpha.toFixed(3)}), ` +
    `inset 0 0 14px rgba(225, 240, 255, ${Math.min(0.6, fresAlpha * 1.2).toFixed(3)}), ` +
    `0 6px 18px rgba(0, 0, 0, ${(0.24 + k * 0.18).toFixed(3)})`;
  const btnOrangeBg =
    `linear-gradient(180deg, rgba(255, 130, 56, 0.92) 0%, rgba(255, 85, 0, 0.82) 56%, rgba(215, 62, 0, 0.9) 100%)`;

  const backdrop = `url(#${FILTER_ID}) blur(${params.blurPx.toFixed(1)}px) saturate(${params.saturate.toFixed(2)}) brightness(${params.brightness.toFixed(2)})`;
  const backdropSimple = `blur(${(params.blurPx * 0.95).toFixed(1)}px) saturate(${params.saturate.toFixed(2)}) brightness(${params.brightness.toFixed(2)})`;
  const backdropBtn = `blur(${Math.max(4, params.blurPx * 0.72).toFixed(1)}px) saturate(${(params.saturate + 0.15).toFixed(2)}) brightness(${(params.brightness + 0.04).toFixed(2)})`;

  return `
    :root {
      --ow-lg-bg: rgba(${bgRgb}, ${bgAlpha.toFixed(3)});
      --ow-lg-card-bg: rgba(${bgRgb}, ${cardAlpha.toFixed(3)});
      --ow-lg-border: rgba(255, 255, 255, ${(rimAlpha * (isLight ? 0.95 : 0.78)).toFixed(3)});
      --ow-lg-shadow: ${insetRim}, ${shadow};
      --ow-lg-backdrop: ${backdrop};
      --ow-lg-backdrop-simple: ${backdropSimple};
      --ow-lg-btn-bg: ${btnGlassBg};
      --ow-lg-btn-bg-orange: ${btnOrangeBg};
      --ow-lg-btn-shadow: ${btnShadow};
      --ow-lg-btn-shadow-hover: ${btnShadowHover};
      --ow-lg-btn-backdrop: ${backdropBtn};
      --ow-lg-top-spec: rgba(255, 255, 255, ${topSpecAlpha.toFixed(3)});
    }

    /* Main navigation bar & bottom player bar — single full-width glass layer, NO inner side borders! */
    body header.header,
    body .header {
      background: linear-gradient(
        180deg,
        rgba(255, 255, 255, ${(isLight ? 0.25 : 0.09 * (0.4 + k * 0.6)).toFixed(3)}) 0%,
        rgba(${bgRgb}, ${bgAlpha.toFixed(3)}) 100%
      ) !important;
      backdrop-filter: ${backdropSimple} !important;
      -webkit-backdrop-filter: ${backdropSimple} !important;
      box-shadow: ${insetRim}, 0 8px 28px rgba(0, 0, 0, ${(0.16 + params.shadowAlpha * 0.85).toFixed(3)}) !important;
      border-left: none !important;
      border-right: none !important;
    }

    body .header__inner,
    body .playControls,
    body .playControls__inner,
    body .playControls__elements,
    body .playControls__soundBadge {
      background: transparent !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
      border: none !important;
    }

    body .playControls__bg {
      background: linear-gradient(
        180deg,
        rgba(255, 255, 255, ${(isLight ? 0.24 : 0.08 * (0.4 + k * 0.6)).toFixed(3)}) 0%,
        rgba(${bgRgb}, ${bgAlpha.toFixed(3)}) 100%
      ) !important;
      backdrop-filter: ${backdropSimple} !important;
      -webkit-backdrop-filter: ${backdropSimple} !important;
      border-top: 1px solid rgba(255, 255, 255, ${(rimAlpha * 0.72).toFixed(3)}) !important;
      border-left: none !important;
      border-right: none !important;
      border-bottom: none !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, ${topSpecAlpha.toFixed(3)}), 0 -8px 28px rgba(0, 0, 0, ${(0.18 + params.shadowAlpha * 0.75).toFixed(3)}) !important;
    }

    /* Glass search input */
    body .headerSearch__input,
    body input.headerSearch__input {
      background: rgba(${bgRgb}, ${Math.max(0.14, cardAlpha - 0.04).toFixed(3)}) !important;
      border: 1px solid rgba(255, 255, 255, ${(rimAlpha * 0.65).toFixed(3)}) !important;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, ${(topSpecAlpha * 0.45).toFixed(3)}), inset 0 2px 6px rgba(0, 0, 0, 0.22) !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
    }

    /* Frameless floating button menus ("Добавить в очередь" / "Добавить в плейлист") — no ugly black box behind pills! */
    body .moreActions,
    body .dropdownContent:has(.moreActions),
    body .dropdownMenu:has(.moreActions),
    body .dropdownContent:has(> .sc-button),
    body .dropdownMenu:has(> .dropdownContent > .sc-button),
    body .g-popup:has(.moreActions) {
      background: transparent !important;
      background-color: transparent !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      border: none !important;
      box-shadow: none !important;
      padding: 4px !important;
      overflow: visible !important;
    }

    body .moreActions {
      display: flex !important;
      flex-direction: column !important;
      gap: 6px !important;
    }

    /* Non-button floating menus, modals, queue panel & expanded volume popover */
    body .headerMenu,
    body .modal__modal,
    body .queue,
    body .queue__panel,
    body .volume.expanded .volume__sliderWrapper,
    body .volume__sliderWrapper:focus-within {
      background: rgba(${bgRgb}, ${Math.min(0.68, bgAlpha + 0.08).toFixed(3)}) !important;
      backdrop-filter: ${backdrop} !important;
      -webkit-backdrop-filter: ${backdrop} !important;
      border: 1px solid rgba(255, 255, 255, ${(rimAlpha * 0.9).toFixed(3)}) !important;
      box-shadow: ${insetRim}, ${shadow} !important;
    }

    body .dropdownMenu:not(:has(.moreActions)):not(:has(.sc-button)),
    body .dropdownContent:not(:has(.moreActions)):not(:has(.sc-button)),
    body .g-popup:not(:has(.moreActions)):not(:has(.dropdownMenu)) {
      background: rgba(${bgRgb}, ${Math.min(0.68, bgAlpha + 0.08).toFixed(3)}) !important;
      backdrop-filter: ${backdrop} !important;
      -webkit-backdrop-filter: ${backdrop} !important;
      border: 1px solid rgba(255, 255, 255, ${(rimAlpha * 0.9).toFixed(3)}) !important;
      box-shadow: ${insetRim}, ${shadow} !important;
    }

    /* Keep resting volume wrapper clean & invisible */
    body .playControls .volume__sliderWrapper {
      background: transparent !important;
      border: none !important;
      box-shadow: none !important;
    }

    /* Content cards, sidebar modules & track-page panels */
    body .sidebarModule,
    body .listenEngagement,
    body .commentForm__wrapper,
    body .settingsForm,
    body .mixedSelectionModule .playableTile__artwork,
    body .collection__section .playableTile,
    body .sound__body,
    body .g-tabs {
      background-color: rgba(${bgRgb}, ${cardAlpha.toFixed(3)}) !important;
      backdrop-filter: ${backdropSimple} !important;
      -webkit-backdrop-filter: ${backdropSimple} !important;
    }

    body .sidebarModule,
    body .listenEngagement,
    body .commentForm__wrapper,
    body .settingsForm {
      border: 1px solid rgba(255, 255, 255, ${(rimAlpha * 0.6).toFixed(3)}) !important;
      border-radius: 10px !important;
      box-shadow: ${insetRim}, 0 6px 20px rgba(0, 0, 0, ${(0.12 + params.shadowAlpha * 0.6).toFixed(3)}) !important;
      padding: 12px 14px;
    }

    /* Volumetric 3D liquid-glass buttons across SoundCloud (normal buttons, outside bottom bar) */
    body .sc-button:not(.sc-button-cta):not(.playControl):not(.sc-button-nostyle):not([class*='ouwave-']),
    body .sc-button-secondary:not([class*='ouwave-']) {
      background: ${btnGlassBg} !important;
      border: 1px solid rgba(255, 255, 255, ${(rimAlpha * 0.85).toFixed(3)}) !important;
      box-shadow: ${btnShadow} !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
      border-radius: 9999px !important;
      transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.16s ease, filter 0.14s ease !important;
    }

    /* Crisp, properly centered circular glass buttons inside the bottom player bar */
    body .playControls .skipControl,
    body .playControls .shuffleControl,
    body .playControls .repeatControl,
    body .playControls .playbackSoundBadge__actions button,
    body .playControls .playbackSoundBadge__showQueue,
    body .playControls .volume__button {
      width: 30px !important;
      min-width: 30px !important;
      max-width: 30px !important;
      height: 30px !important;
      min-height: 30px !important;
      max-height: 30px !important;
      padding: 0 !important;
      margin: 0 3px !important;
      align-self: center !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex: 0 0 30px !important;
      background: ${btnGlassBg} !important;
      background-position: center !important;
      background-repeat: no-repeat !important;
      border: 1px solid rgba(255, 255, 255, ${(rimAlpha * 0.82).toFixed(3)}) !important;
      box-shadow: ${btnShadow} !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
      border-radius: 9999px !important;
      overflow: hidden !important;
      box-sizing: border-box !important;
      transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.16s ease, filter 0.14s ease !important;
    }

    body .playControls .skipControl::before,
    body .playControls .shuffleControl::before,
    body .playControls .repeatControl::before,
    body .playControls .playbackSoundBadge__showQueue::before,
    body .playControls .volume__button::before {
      margin: 0 !important;
      background-position: center !important;
    }

    body .playControls .skipControl svg,
    body .playControls .shuffleControl svg,
    body .playControls .repeatControl svg,
    body .playControls .playbackSoundBadge__actions button svg,
    body .playControls .playbackSoundBadge__showQueue svg,
    body .playControls .volume__button svg {
      width: 15px !important;
      height: 15px !important;
      margin: 0 !important;
      display: block !important;
    }

    body .sc-button:not(.sc-button-cta):not(.playControl):not(.sc-button-nostyle):not([class*='ouwave-']):hover,
    body .sc-button-secondary:not([class*='ouwave-']):hover,
    body .playControls .skipControl:hover,
    body .playControls .shuffleControl:hover,
    body .playControls .repeatControl:hover,
    body .playControls .playbackSoundBadge__actions button:hover,
    body .playControls .playbackSoundBadge__showQueue:hover,
    body .playControls .volume__button:hover {
      box-shadow: ${btnShadowHover} !important;
      filter: brightness(1.12) !important;
      transform: translateY(-1px) !important;
    }

    body .sc-button:not(.sc-button-cta):not(.playControl):not(.sc-button-nostyle):not([class*='ouwave-']):active,
    body .playControls .skipControl:active,
    body .playControls .shuffleControl:active,
    body .playControls .repeatControl:active {
      transform: scale(0.95) !important;
      filter: brightness(0.96) !important;
    }

    /* Glossy orange glass accent for primary CTAs & bottom Play circle */
    body .sc-button-cta,
    body .sc-button-orange {
      background: ${btnOrangeBg} !important;
      border: 1px solid rgba(255, 210, 180, 0.55) !important;
      box-shadow: inset 0 1.2px 0 rgba(255, 235, 220, 0.65), inset 0 -2px 5px rgba(120, 28, 0, 0.35), 0 6px 18px rgba(255, 85, 0, 0.34) !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
    }

    body .playControls .playControl {
      box-shadow: inset 0 2px 3px rgba(255, 255, 255, 0.85), inset 0 -3px 6px rgba(0, 0, 0, 0.18), 0 6px 18px rgba(0, 0, 0, 0.42) !important;
    }
  `;
}

function getWebiDoc(): Document | null {
  try {
    const iframe = document.querySelector<HTMLIFrameElement>(
      'iframe.webiIframeV2Layout, iframe.webiIframe',
    );
    const doc = iframe?.contentDocument;
    if (!doc || !doc.body) return null;
    if (doc.location?.pathname?.includes('/pages/standby')) return null;
    return doc;
  } catch {
    return null;
  }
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

  private iframeTimer: number | null = null;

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

  private applyToDoc(doc: Document, css: string, svgMarkup?: string): void {
    if (svgMarkup) {
      let svg = doc.getElementById(SVG_ID) as SVGSVGElement | null;
      if (!svg) {
        svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.id = SVG_ID;
        svg.setAttribute('width', '0');
        svg.setAttribute('height', '0');
        svg.setAttribute('aria-hidden', 'true');
        svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;';
        (doc.body || doc.documentElement).appendChild(svg);
      }
      svg.innerHTML = svgMarkup;
    }

    let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = doc.createElement('style');
      style.id = STYLE_ID;
    }
    style.textContent = css;
    // Always re-append as last style in <head> so Liquid Glass layers cleanly over OLED fills
    (doc.head || doc.documentElement).appendChild(style);
  }

  private apply(): void {
    if (this.intensity <= 0) {
      document.getElementById(SVG_ID)?.remove();
      document.getElementById(STYLE_ID)?.remove();
      const webi = getWebiDoc();
      if (webi) {
        webi.getElementById(SVG_ID)?.remove();
        webi.getElementById(STYLE_ID)?.remove();
      }
      if (this.iframeTimer !== null) {
        clearInterval(this.iframeTimer);
        this.iframeTimer = null;
      }
      return;
    }

    const params = computeLiquidGlassParams(this.intensity);
    if (!this.cachedDispUrl || Math.abs(this.cachedDispIntensity - this.intensity) >= 3) {
      this.cachedDispUrl = buildDisplacementMapDataUrl(params.refract);
      this.cachedDispIntensity = this.intensity;
    }

    const svgMarkup = this.cachedDispUrl ? buildSvgMarkup(this.cachedDispUrl, params) : undefined;
    const css = buildPageGlassCss(params, this.theme, this.oled);
    this.applyToDoc(document, css, svgMarkup);

    const webi = getWebiDoc();
    if (webi) this.applyToDoc(webi, css, svgMarkup);

    if (this.iframeTimer === null) {
      this.iframeTimer = window.setInterval(() => {
        if (this.intensity <= 0) return;
        const doc = getWebiDoc();
        if (doc && !doc.getElementById(STYLE_ID)) {
          const p = computeLiquidGlassParams(this.intensity);
          this.applyToDoc(
            doc,
            buildPageGlassCss(p, this.theme, this.oled),
            this.cachedDispUrl ? buildSvgMarkup(this.cachedDispUrl, p) : undefined,
          );
        }
      }, 1200);
    }
  }
}
