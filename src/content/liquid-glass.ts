import { DEFAULT_LIQUID_GLASS_CONFIG } from '../shared/storage';
import type { LiquidGlassConfig } from '../shared/types';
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
  topSpecular: number;
  opacity: number;
  cornerRadius: number;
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

/**
 * Computes effective uniforms from either a simple 0..100 scalar OR full LiquidGlassConfig.
 * Every glow/refraction/blur knob scales down cleanly to exact 0 when turned off.
 */
export function computeLiquidGlassParams(
  input: number | LiquidGlassConfig,
): LiquidGlassParams {
  if (typeof input === 'number') {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(input) ? input : 0));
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
      topSpecular: k * 0.5,
      opacity: 0.26,
      cornerRadius: 12,
      shadowAlpha: k * 0.3,
      displacementScale: k * 24,
    };
  }

  const intensity = Math.max(0, Math.min(100, Number.isFinite(input.intensity) ? input.intensity : 0));
  const k = intensity / 100;
  const refract = Math.max(0, input.refraction) * k;
  const edgeHL = Math.max(0, input.edgeHighlight) * k;
  return {
    intensity,
    refract,
    chroma: Math.max(0, input.chromAberration) * k,
    blurPx: k === 0 ? 0 : Math.max(0, input.blurPx) * (0.35 + k * 0.65),
    saturate: 1 + (input.saturation - 1) * k,
    brightness: 1 + (input.brightness - 1) * k,
    fresnel: edgeHL,
    edgeHL,
    topSpecular: Math.max(0, input.topSpecular) * k,
    opacity: Math.max(0.05, Math.min(0.9, input.opacity)),
    cornerRadius: Math.max(4, Math.min(40, input.cornerRadius)),
    shadowAlpha: Math.max(0, input.shadowOpacity) * k,
    displacementScale: refract * 35,
  };
}

/**
 * Generates a 128x128 RGB displacement map encoding ybouane/liquidglass's biconvex dual-surface
 * refraction (ior = 1.5, entry + exit + throughRefr + subtle center pull).
 */
function buildDisplacementMapDataUrl(refract: number, cornerRadius: number): string {
  if (refract <= 0.001) return '';
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = size / 2;
  const radius = Math.max(10, Math.min(54, cornerRadius * 1.4));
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
      const entry = 2 + thickNorm * 0.5;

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
  const sG = Math.max(0, params.displacementScale * 1.45);
  const caOffset = params.chroma * 16;
  const sR = sG * (1 + caOffset);
  const sB = sG * Math.max(0, 1 - caOffset);

  if (sG <= 0.1 || !dispUrl) {
    return `<defs><filter id="${FILTER_ID}"><feGaussianBlur stdDeviation="${(params.blurPx * 0.18).toFixed(2)}" /></filter></defs>`;
  }

  if (params.chroma <= 0.002) {
    return `<defs>
  <filter id="${FILTER_ID}" x="-8%" y="-8%" width="116%" height="116%" color-interpolation-filters="sRGB">
    <feImage href="${dispUrl}" x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="dispMap" />
    <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="${sG.toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="disp" />
    <feGaussianBlur in="disp" stdDeviation="${(params.blurPx * 0.18).toFixed(2)}" />
  </filter>
</defs>`;
  }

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
    <feGaussianBlur in="rgb" stdDeviation="${(params.blurPx * 0.18).toFixed(2)}" />
  </filter>
</defs>`;
}

function buildPageGlassCss(params: LiquidGlassParams, theme: SiteTheme, oled: boolean): string {
  const isLight = theme === 'light';
  const k = params.intensity / 100;

  const bgAlpha = isLight
    ? Math.min(0.92, params.opacity + 0.14)
    : oled
      ? Math.max(0.05, params.opacity * 0.85)
      : params.opacity;
  const cardAlpha = Math.max(0.04, bgAlpha * 0.82);
  const bgRgb = isLight ? '255, 255, 255' : oled ? '0, 0, 0' : '20, 20, 26';

  // Edge glow / border / top specular ALL drop strictly to 0 when user slides them to 0!
  const edge = params.edgeHL;
  const topSpec = params.topSpecular;
  const borderAlpha = isLight ? edge * 0.85 : edge * 0.55;
  const fresAlpha = isLight ? edge * 0.42 : edge * 0.28;
  const topAlpha = isLight ? topSpec * 0.95 : topSpec * 0.72;
  const bottomShadeAlpha = isLight ? params.shadowAlpha * 0.25 : params.shadowAlpha * 0.75;
  const btnAlpha = Math.max(0.05, bgAlpha * 0.9);
  const radius = Math.round(params.cornerRadius);

  const shadowParts: string[] = [];
  if (topAlpha > 0.005) {
    shadowParts.push(`inset 0 1px 0 rgba(255, 255, 255, ${topAlpha.toFixed(3)})`);
  }
  if (edge > 0.005) {
    shadowParts.push(`inset 0 -1px 0 rgba(255, 255, 255, ${(borderAlpha * 0.45).toFixed(3)})`);
    shadowParts.push(`inset 0 0 16px rgba(210, 232, 255, ${fresAlpha.toFixed(3)})`);
  }
  const insetRim = shadowParts.length > 0 ? shadowParts.join(', ') : 'none';
  const outerShadow =
    params.shadowAlpha > 0.005
      ? `0 12px 34px rgba(0, 0, 0, ${(params.shadowAlpha * 1.15).toFixed(3)})`
      : 'none';
  const panelShadow = [insetRim !== 'none' ? insetRim : '', outerShadow !== 'none' ? outerShadow : '']
    .filter(Boolean)
    .join(', ') || 'none';

  const btnGlassBg = isLight
    ? `linear-gradient(180deg, rgba(255, 255, 255, ${Math.min(0.95, btnAlpha + topSpec * 0.35).toFixed(3)}) 0%, rgba(245, 247, 255, ${btnAlpha.toFixed(3)}) 58%, rgba(255, 255, 255, ${Math.min(0.9, btnAlpha + edge * 0.2).toFixed(3)}) 100%)`
    : `linear-gradient(180deg, rgba(255, 255, 255, ${(topSpec * 0.36).toFixed(3)}) 0%, rgba(${bgRgb}, ${btnAlpha.toFixed(3)}) 54%, rgba(255, 255, 255, ${(edge * 0.16).toFixed(3)}) 100%)`;

  const btnShadowParts: string[] = [];
  if (topAlpha > 0.005) {
    btnShadowParts.push(`inset 0 1.2px 0 rgba(255, 255, 255, ${Math.min(1, topAlpha * 1.05).toFixed(3)})`);
  }
  if (bottomShadeAlpha > 0.005) {
    btnShadowParts.push(`inset 0 -2px 5px rgba(0, 0, 0, ${bottomShadeAlpha.toFixed(3)})`);
  }
  if (fresAlpha > 0.005) {
    btnShadowParts.push(`inset 0 0 10px rgba(215, 235, 255, ${(fresAlpha * 0.8).toFixed(3)})`);
  }
  if (params.shadowAlpha > 0.005) {
    btnShadowParts.push(`0 4px 12px rgba(0, 0, 0, ${(params.shadowAlpha * 0.9).toFixed(3)})`);
  }
  const btnShadow = btnShadowParts.join(', ') || 'none';
  const btnShadowHover = btnShadowParts.length > 0
    ? [
        topAlpha > 0.005 ? `inset 0 1.5px 0 rgba(255, 255, 255, ${Math.min(1, topAlpha * 1.25).toFixed(3)})` : '',
        bottomShadeAlpha > 0.005 ? `inset 0 -2px 6px rgba(0, 0, 0, ${bottomShadeAlpha.toFixed(3)})` : '',
        fresAlpha > 0.005 ? `inset 0 0 14px rgba(225, 240, 255, ${Math.min(0.6, fresAlpha * 1.25).toFixed(3)})` : '',
        params.shadowAlpha > 0.005 ? `0 6px 18px rgba(0, 0, 0, ${(params.shadowAlpha * 1.15).toFixed(3)})` : '',
      ].filter(Boolean).join(', ')
    : 'none';

  const [ar, ag, ab] = (() => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--ow-accent-rgb').trim();
    const parts = raw.split(',').map((s) => Number(s.trim()));
    return parts.length === 3 && parts.every(Number.isFinite) ? parts : [255, 85, 0];
  })();
  const btnOrangeBg =
    `linear-gradient(180deg, rgba(${ar}, ${ag}, ${ab}, 0.94) 0%, rgba(${ar}, ${ag}, ${ab}, 0.78) 56%, rgba(${Math.max(0, ar - 35)}, ${Math.max(0, ag - 20)}, ${Math.max(0, ab - 20)}, 0.92) 100%)`;

  const hasFilter = params.refract > 0.005;
  const backdropCore = `blur(${params.blurPx.toFixed(1)}px) saturate(${params.saturate.toFixed(2)}) brightness(${params.brightness.toFixed(2)})`;
  const backdrop = hasFilter ? `url(#${FILTER_ID}) ${backdropCore}` : backdropCore;
  const backdropSimple = backdropCore;
  const backdropBtn = `blur(${Math.max(0, params.blurPx * 0.72).toFixed(1)}px) saturate(${(params.saturate + 0.1 * k).toFixed(2)}) brightness(${(params.brightness + 0.03 * k).toFixed(2)})`;
  const borderCss = borderAlpha > 0.005
    ? `1px solid rgba(255, 255, 255, ${borderAlpha.toFixed(3)})`
    : '1px solid transparent';

  return `
    :root {
      --ow-lg-bg: rgba(${bgRgb}, ${bgAlpha.toFixed(3)});
      --ow-lg-card-bg: rgba(${bgRgb}, ${cardAlpha.toFixed(3)});
      --ow-lg-border: ${borderAlpha > 0.005 ? `rgba(255, 255, 255, ${borderAlpha.toFixed(3)})` : 'rgba(255, 255, 255, 0.06)'};
      --ow-lg-shadow: ${panelShadow};
      --ow-lg-backdrop: ${backdrop};
      --ow-lg-backdrop-simple: ${backdropSimple};
      --ow-lg-btn-bg: ${btnGlassBg};
      --ow-lg-btn-bg-orange: ${btnOrangeBg};
      --ow-lg-btn-shadow: ${btnShadow};
      --ow-lg-btn-shadow-hover: ${btnShadowHover};
      --ow-lg-btn-backdrop: ${backdropBtn};
      --ow-lg-radius: ${radius}px;
      --ow-lg-top-spec: rgba(255, 255, 255, ${topAlpha.toFixed(3)});
    }

    /* Main navigation bar & bottom player bar — single full-width glass layer, NO inner side borders! */
    body header.header,
    body .header {
      background: linear-gradient(
        180deg,
        rgba(255, 255, 255, ${(isLight ? topSpec * 0.25 : topSpec * 0.12).toFixed(3)}) 0%,
        rgba(${bgRgb}, ${bgAlpha.toFixed(3)}) 100%
      ) !important;
      backdrop-filter: ${backdropSimple} !important;
      -webkit-backdrop-filter: ${backdropSimple} !important;
      box-shadow: ${panelShadow} !important;
      border-left: none !important;
      border-right: none !important;
    }

    body .header__inner,
    body .playControls,
    body .playControls__inner,
    body .playControls__soundBadge,
    body .playControls .playbackSoundBadge__like,
    body .playControls .playbackSoundBadge__follow,
    body .playControls .ouwave-badge-like,
    body .playControls .playControls__shuffle,
    body .playControls .playControls__repeat,
    body .playControls .playControls__volume,
    body .playControls .playControls__queue,
    body .playControls .playControls__castControl,
    body .playControls .playControls__control,
    body .playControls .playControls__timeline,
    body .playControls .volume,
    body .playControls .volume__iconWrapper {
      background: transparent !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
      border: none !important;
    }

    body .playControls__elements {
      display: flex !important;
      align-items: center !important;
      background: transparent !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
      border: none !important;
    }

    body .playControls__bg {
      background: linear-gradient(
        180deg,
        rgba(255, 255, 255, ${(isLight ? topSpec * 0.22 : topSpec * 0.1).toFixed(3)}) 0%,
        rgba(${bgRgb}, ${bgAlpha.toFixed(3)}) 100%
      ) !important;
      backdrop-filter: ${backdropSimple} !important;
      -webkit-backdrop-filter: ${backdropSimple} !important;
      border-top: ${borderAlpha > 0.005 ? `1px solid rgba(255, 255, 255, ${(borderAlpha * 0.85).toFixed(3)})` : '1px solid rgba(255,255,255,0.06)'} !important;
      border-left: none !important;
      border-right: none !important;
      border-bottom: none !important;
      box-shadow: ${topAlpha > 0.005 ? `inset 0 1px 0 rgba(255, 255, 255, ${topAlpha.toFixed(3)}), ` : ''}0 -8px 28px rgba(0, 0, 0, ${(params.shadowAlpha * 0.9).toFixed(3)}) !important;
    }

    /* Glass search input */
    body .headerSearch__input,
    body input.headerSearch__input {
      background: rgba(${bgRgb}, ${Math.max(0.05, cardAlpha).toFixed(3)}) !important;
      border: ${borderCss} !important;
      border-radius: ${Math.min(20, radius)}px !important;
      box-shadow: ${topAlpha > 0.005 ? `inset 0 1px 0 rgba(255, 255, 255, ${(topAlpha * 0.5).toFixed(3)}), ` : ''}inset 0 2px 6px rgba(0, 0, 0, 0.2) !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
    }

    /* Frameless floating button menus ("Добавить в очередь" / "Добавить в плейлист") */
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
    body .volume__sliderWrapper:focus-within,
    body .dropdownMenu:not(:has(.moreActions)):not(:has(.sc-button)),
    body .dropdownContent:not(:has(.moreActions)):not(:has(.sc-button)),
    body .g-popup:not(:has(.moreActions)):not(:has(.dropdownMenu)) {
      background: rgba(${bgRgb}, ${Math.min(0.86, bgAlpha + 0.06).toFixed(3)}) !important;
      backdrop-filter: ${backdrop} !important;
      -webkit-backdrop-filter: ${backdrop} !important;
      border: ${borderCss} !important;
      border-radius: ${radius}px !important;
      box-shadow: ${panelShadow} !important;
    }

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
      border: ${borderCss} !important;
      border-radius: ${radius}px !important;
      box-shadow: ${panelShadow} !important;
      padding: 12px 14px;
    }

    /* Volumetric 3D liquid-glass buttons */
    body .sc-button:not(.sc-button-cta):not(.playControl):not(.sc-button-nostyle):not([class*='ouwave-']),
    body .sc-button-secondary:not([class*='ouwave-']) {
      background: ${btnGlassBg} !important;
      border: ${borderCss} !important;
      box-shadow: ${btnShadow} !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
      border-radius: 9999px !important;
      transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.16s ease, filter 0.14s ease !important;
    }

    /* Crisp circular glass buttons inside the bottom player bar */
    html body .playControls .skipControl,
    html body .playControls .shuffleControl,
    html body .playControls .repeatControl,
    html body .playControls .playbackSoundBadge__actions button,
    html body .playControls .playbackSoundBadge__showQueue,
    html body .playControls .volume__button,
    html body .playControls button.ouwave-lyrics-circle.bottom {
      width: 30px !important;
      min-width: 30px !important;
      max-width: 30px !important;
      height: 30px !important;
      min-height: 30px !important;
      max-height: 30px !important;
      padding: 0 !important;
      margin: 0 4px !important;
      left: 0 !important;
      right: 0 !important;
      align-self: center !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex: 0 0 30px !important;
      background: ${btnGlassBg} !important;
      background-position: center !important;
      background-repeat: no-repeat !important;
      border: ${borderCss} !important;
      box-shadow: ${btnShadow} !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
      border-radius: 9999px !important;
      overflow: hidden !important;
      box-sizing: border-box !important;
      color: var(--ow-user-accent, #ff5500) !important;
      transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.16s ease, filter 0.35s ease, color 0.35s ease, background 0.35s ease, border-color 0.35s ease !important;
    }

    html body #ouwave-boost-bar .ow-boost-btn:not(.active) {
      background: ${btnGlassBg} !important;
      border: ${borderCss} !important;
      box-shadow: ${btnShadow} !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
    }

    html body button.ouwave-lyrics-circle.floating {
      height: 38px !important;
      min-height: 38px !important;
      padding: 0 16px !important;
      background: ${btnGlassBg} !important;
      border: ${borderCss} !important;
      box-shadow: ${btnShadow} !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
      color: #ffffff !important;
      transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.16s ease, filter 0.35s ease, color 0.35s ease !important;
    }

    html body .playControls .skipControl__previous,
    html body .playControls .skipControl__next {
      margin: 0 4px !important;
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
      width: 14px !important;
      height: 14px !important;
      max-width: 14px !important;
      max-height: 14px !important;
      margin: 0 !important;
      display: block !important;
    }

    body .playControls .shuffleControl {
      background-size: 14px 14px !important;
    }

    body .playControls .shuffleControl::before,
    body .playControls .shuffleControl svg {
      transform: scale(0.78) !important;
      transform-origin: center !important;
    }

    body .sc-button:not(.sc-button-cta):not(.playControl):not(.sc-button-nostyle):not([class*='ouwave-']):hover,
    body .sc-button-secondary:not([class*='ouwave-']):hover,
    html body .playControls .skipControl:hover,
    html body .playControls .shuffleControl:hover,
    html body .playControls .repeatControl:hover,
    html body .playControls .playbackSoundBadge__actions button:hover,
    html body .playControls .playbackSoundBadge__showQueue:hover,
    html body .playControls .volume__button:hover,
    html body .playControls button.ouwave-lyrics-circle.bottom:hover,
    html body button.ouwave-lyrics-circle.floating:hover {
      box-shadow: ${btnShadowHover} !important;
      filter: brightness(1.12) !important;
      transform: translateY(-1px) !important;
    }

    body .sc-button:not(.sc-button-cta):not(.playControl):not(.sc-button-nostyle):not([class*='ouwave-']):active,
    body .playControls .skipControl:active,
    body .playControls .shuffleControl:active,
    body .playControls .repeatControl:active,
    html body .playControls button.ouwave-lyrics-circle.bottom:active {
      transform: scale(0.95) !important;
      filter: brightness(0.96) !important;
    }

    body .sc-button-cta,
    body .sc-button-orange {
      background: ${btnOrangeBg} !important;
      border: 1px solid rgba(255, 255, 255, ${(0.22 + topSpec * 0.35).toFixed(3)}) !important;
      box-shadow: inset 0 1.2px 0 rgba(255, 255, 255, ${(topSpec * 0.65).toFixed(3)}), inset 0 -2px 5px rgba(0, 0, 0, 0.25), 0 6px 18px rgba(${ar}, ${ag}, ${ab}, 0.32) !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
    }

    /* Centered symmetrical glass Play button (ALWAYS crisp white icon on dark backdrop, smooth black on light backdrop) */
    html body .playControls .playControl {
      position: relative !important;
      width: 36px !important;
      min-width: 36px !important;
      max-width: 36px !important;
      height: 36px !important;
      min-height: 36px !important;
      max-height: 36px !important;
      padding: 0 !important;
      margin: 0 6px !important;
      left: 0 !important;
      right: 0 !important;
      align-self: center !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex: 0 0 36px !important;
      border-radius: 9999px !important;
      background: ${btnGlassBg} !important;
      background-image: ${btnGlassBg} !important;
      color: #ffffff !important;
      border: ${borderCss} !important;
      box-shadow: inset 0 2px 3px rgba(255, 255, 255, ${(0.3 + topSpec * 0.6).toFixed(3)}), inset 0 -3px 6px rgba(0, 0, 0, 0.18), 0 6px 18px rgba(0, 0, 0, ${(params.shadowAlpha * 1.1).toFixed(3)}) !important;
      backdrop-filter: ${backdropBtn} !important;
      -webkit-backdrop-filter: ${backdropBtn} !important;
      transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.16s ease, filter 0.35s ease, background 0.35s ease, border-color 0.35s ease, color 0.35s ease !important;
    }
    html body .playControls .playControl > * {
      opacity: 0 !important;
      pointer-events: none !important;
    }
    html body .playControls .playControl::before {
      content: none !important;
      display: none !important;
    }
    html body .playControls .playControl::after {
      content: '' !important;
      position: absolute !important;
      inset: 0 !important;
      display: block !important;
      background-color: transparent !important;
      background-repeat: no-repeat !important;
      background-position: center !important;
      background-size: 16px 16px !important;
      pointer-events: none !important;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23ffffff'%3E%3Cpath d='M8 5v14l11-7z'/%3E%3C/svg%3E") !important;
      filter: none !important;
      transition: filter 0.35s ease, opacity 0.25s ease !important;
    }
    html body .playControls .playControl.playing::after {
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%23ffffff'%3E%3Crect x='6' y='5' width='4.2' height='14' rx='1'/%3E%3Crect x='13.8' y='5' width='4.2' height='14' rx='1'/%3E%3C/svg%3E") !important;
    }
    html body .playControls .playControl:hover {
      box-shadow: ${btnShadowHover} !important;
      filter: brightness(1.12) !important;
      transform: translateY(-1px) !important;
    }
    html body .playControls .playControl:active {
      transform: scale(0.95) !important;
    }

    /* Smooth adaptive white ↔ black icon transition based on real backdrop luminance */
    html body .playControls .skipControl::before,
    html body .playControls .skipControl::after,
    html body .playControls .skipControl > *,
    html body .playControls .skipControl svg,
    html body .playControls .shuffleControl::before,
    html body .playControls .shuffleControl::after,
    html body .playControls .shuffleControl > *,
    html body .playControls .shuffleControl svg,
    html body .playControls .repeatControl::before,
    html body .playControls .repeatControl::after,
    html body .playControls .repeatControl > *,
    html body .playControls .repeatControl svg,
    html body .playControls .volume__button::before,
    html body .playControls .volume__button::after,
    html body .playControls .volume__button > *,
    html body .playControls .volume__button svg,
    html body .playControls .playbackSoundBadge__showQueue::before,
    html body .playControls .playbackSoundBadge__showQueue::after,
    html body .playControls .playbackSoundBadge__showQueue > *,
    html body .playControls .playbackSoundBadge__showQueue svg,
    html body .playControls button.ouwave-lyrics-circle.bottom svg {
      transition: filter 0.35s ease, color 0.35s ease, fill 0.35s ease, stroke 0.35s ease !important;
    }

    /* Default (dark backdrop): non-active icons are crisp WHITE */
    html body .playControls .skipControl:not([data-ow-icon-tone='light']),
    html body .playControls .volume__button:not([data-ow-icon-tone='light']),
    html body .playControls .playbackSoundBadge__showQueue:not([data-ow-icon-tone='light']),
    html body .playControls .shuffleControl:not(.m-shuffling):not(.sc-button-selected):not([data-ow-icon-tone='light']),
    html body .playControls .repeatControl:not(.m-one):not(.m-all):not(.sc-button-selected):not([data-ow-icon-tone='light']) {
      color: #ffffff !important;
    }
    html body .playControls .skipControl:not([data-ow-icon-tone='light'])::before,
    html body .playControls .skipControl:not([data-ow-icon-tone='light'])::after,
    html body .playControls .skipControl:not([data-ow-icon-tone='light']) > *:not(.sc-visuallyhidden),
    html body .playControls .skipControl:not([data-ow-icon-tone='light']) svg,
    html body .playControls .volume__button:not([data-ow-icon-tone='light'])::before,
    html body .playControls .volume__button:not([data-ow-icon-tone='light'])::after,
    html body .playControls .volume__button:not([data-ow-icon-tone='light']) > *:not(.sc-visuallyhidden),
    html body .playControls .volume__button:not([data-ow-icon-tone='light']) svg,
    html body .playControls .playbackSoundBadge__showQueue:not([data-ow-icon-tone='light'])::before,
    html body .playControls .playbackSoundBadge__showQueue:not([data-ow-icon-tone='light'])::after,
    html body .playControls .playbackSoundBadge__showQueue:not([data-ow-icon-tone='light']) > *:not(.sc-visuallyhidden),
    html body .playControls .playbackSoundBadge__showQueue:not([data-ow-icon-tone='light']) svg,
    html body .playControls .shuffleControl:not(.m-shuffling):not(.sc-button-selected):not([data-ow-icon-tone='light'])::before,
    html body .playControls .shuffleControl:not(.m-shuffling):not(.sc-button-selected):not([data-ow-icon-tone='light'])::after,
    html body .playControls .shuffleControl:not(.m-shuffling):not(.sc-button-selected):not([data-ow-icon-tone='light']) > *:not(.sc-visuallyhidden),
    html body .playControls .shuffleControl:not(.m-shuffling):not(.sc-button-selected):not([data-ow-icon-tone='light']) svg,
    html body .playControls .repeatControl:not(.m-one):not(.m-all):not(.sc-button-selected):not([data-ow-icon-tone='light'])::before,
    html body .playControls .repeatControl:not(.m-one):not(.m-all):not(.sc-button-selected):not([data-ow-icon-tone='light'])::after,
    html body .playControls .repeatControl:not(.m-one):not(.m-all):not(.sc-button-selected):not([data-ow-icon-tone='light']) > *:not(.sc-visuallyhidden),
    html body .playControls .repeatControl:not(.m-one):not(.m-all):not(.sc-button-selected):not([data-ow-icon-tone='light']) svg {
      filter: brightness(0) invert(1) !important;
    }

    /* Light backdrop behind button: frosted white glass pill + smooth fade to crisp BLACK ink */
    html body .playControls [data-ow-icon-tone='light']:not(.ouwave-lyrics-circle) {
      background: rgba(255, 255, 255, 0.56) !important;
      border-color: rgba(0, 0, 0, 0.16) !important;
      color: #111111 !important;
    }
    html body .playControls .playControl[data-ow-icon-tone='light']::after {
      filter: brightness(0) !important;
    }
    html body .playControls .skipControl[data-ow-icon-tone='light']::before,
    html body .playControls .skipControl[data-ow-icon-tone='light']::after,
    html body .playControls .skipControl[data-ow-icon-tone='light'] > *:not(.sc-visuallyhidden),
    html body .playControls .skipControl[data-ow-icon-tone='light'] svg,
    html body .playControls .volume__button[data-ow-icon-tone='light']::before,
    html body .playControls .volume__button[data-ow-icon-tone='light']::after,
    html body .playControls .volume__button[data-ow-icon-tone='light'] > *:not(.sc-visuallyhidden),
    html body .playControls .volume__button[data-ow-icon-tone='light'] svg,
    html body .playControls .playbackSoundBadge__showQueue[data-ow-icon-tone='light']::before,
    html body .playControls .playbackSoundBadge__showQueue[data-ow-icon-tone='light']::after,
    html body .playControls .playbackSoundBadge__showQueue[data-ow-icon-tone='light'] > *:not(.sc-visuallyhidden),
    html body .playControls .playbackSoundBadge__showQueue[data-ow-icon-tone='light'] svg,
    html body .playControls .shuffleControl[data-ow-icon-tone='light']:not(.m-shuffling):not(.sc-button-selected)::before,
    html body .playControls .shuffleControl[data-ow-icon-tone='light']:not(.m-shuffling):not(.sc-button-selected)::after,
    html body .playControls .shuffleControl[data-ow-icon-tone='light']:not(.m-shuffling):not(.sc-button-selected) > *:not(.sc-visuallyhidden),
    html body .playControls .shuffleControl[data-ow-icon-tone='light']:not(.m-shuffling):not(.sc-button-selected) svg,
    html body .playControls .repeatControl[data-ow-icon-tone='light']:not(.m-one):not(.m-all):not(.sc-button-selected)::before,
    html body .playControls .repeatControl[data-ow-icon-tone='light']:not(.m-one):not(.m-all):not(.sc-button-selected)::after,
    html body .playControls .repeatControl[data-ow-icon-tone='light']:not(.m-one):not(.m-all):not(.sc-button-selected) > *:not(.sc-visuallyhidden),
    html body .playControls .repeatControl[data-ow-icon-tone='light']:not(.m-one):not(.m-all):not(.sc-button-selected) svg {
      filter: brightness(0) !important;
    }
    html body .playControls button.ouwave-lyrics-circle.bottom[data-ow-icon-tone='light'] {
      background: rgba(255, 255, 255, 0.56) !important;
      border-color: rgba(0, 0, 0, 0.18) !important;
      color: #111111 !important;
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
  private config: LiquidGlassConfig = { ...DEFAULT_LIQUID_GLASS_CONFIG };
  private theme: SiteTheme = 'dark';
  private oled = false;
  private cachedDispUrl = '';
  private cachedDispKey = '';
  private iframeTimer: number | null = null;
  private contrastTimer: number | null = null;
  private scrollRaf: number | null = null;
  private scrollBound = false;
  private sampleCanvas: HTMLCanvasElement | null = null;
  private cachedBgSrc = '';
  private cachedBgImg: HTMLImageElement | null = null;
  private cachedBgImgLoaded = false;

  private handleScrollOrResize = (): void => {
    if (this.scrollRaf !== null) return;
    this.scrollRaf = window.requestAnimationFrame(() => {
      this.scrollRaf = null;
      this.updateBottomBarContrast();
    });
  };

  setState(config: LiquidGlassConfig, theme: SiteTheme, oled: boolean): void {
    this.config = { ...config };
    this.theme = theme;
    this.oled = oled;
    this.apply();
  }

  private sampleMediaLuminance(
    media: HTMLVideoElement | HTMLImageElement,
    mediaW: number,
    mediaH: number,
    containerRect: DOMRect,
    targetRect: DOMRect,
    brightnessMul: number,
    dimAlpha: number,
  ): number | null {
    if (mediaW <= 0 || mediaH <= 0 || containerRect.width <= 0 || containerRect.height <= 0) {
      return null;
    }
    if (!this.sampleCanvas) {
      this.sampleCanvas = document.createElement('canvas');
      this.sampleCanvas.width = 4;
      this.sampleCanvas.height = 4;
    }
    const ctx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const mediaAspect = mediaW / mediaH;
    const viewAspect = containerRect.width / containerRect.height;
    let drawW = containerRect.width;
    let drawH = containerRect.height;
    let offsetX = containerRect.left;
    let offsetY = containerRect.top;
    if (mediaAspect > viewAspect) {
      drawH = containerRect.height;
      drawW = containerRect.height * mediaAspect;
      offsetX = containerRect.left + (containerRect.width - drawW) / 2;
    } else {
      drawW = containerRect.width;
      drawH = containerRect.width / mediaAspect;
      offsetY = containerRect.top + (containerRect.height - drawH) / 2;
    }
    const sx = ((targetRect.left - offsetX) / drawW) * mediaW;
    const sy = ((targetRect.top - offsetY) / drawH) * mediaH;
    const sw = Math.max(1, (targetRect.width / drawW) * mediaW);
    const sh = Math.max(1, (targetRect.height / drawH) * mediaH);

    try {
      ctx.clearRect(0, 0, 4, 4);
      ctx.drawImage(media, sx, sy, sw, sh, 0, 0, 4, 4);
      const data = ctx.getImageData(0, 0, 4, 4).data;
      let lumSum = 0;
      const px = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        const r = Math.min(255, data[i] * brightnessMul) * (1 - dimAlpha);
        const g = Math.min(255, data[i + 1] * brightnessMul) * (1 - dimAlpha);
        const b = Math.min(255, data[i + 2] * brightnessMul) * (1 - dimAlpha);
        lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      }
      return lumSum / px;
    } catch {
      return null;
    }
  }

  private sampleDomLuminance(rect: DOMRect): number | null {
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    try {
      const stack = document.elementsFromPoint(cx, cy);
      for (const el of stack) {
        if (
          el.closest('.playControls') ||
          el.id === 'ouwave-custom-bg-layer' ||
          el.id === 'ouwave-atmosphere-layer' ||
          el.closest('#ouwave-custom-bg-layer, #ouwave-atmosphere-layer')
        ) {
          continue;
        }
        // Sample visible non-tainted <img> scrolling right behind the button (e.g. bright track artwork!)
        if (el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0) {
          const imgLum = this.sampleMediaLuminance(
            el,
            el.naturalWidth,
            el.naturalHeight,
            el.getBoundingClientRect(),
            rect,
            1,
            0,
          );
          if (imgLum !== null) return imgLum;
        }
        const bg = getComputedStyle(el).backgroundColor;
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/.exec(bg);
        if (!m) continue;
        const a = m[4] === undefined ? 1 : Number(m[4]);
        if (a < 0.35) continue;
        return (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
      }
    } catch {
      // Ignore
    }
    return null;
  }

  private updateBottomBarContrast(): void {
    if (document.hidden || this.config.intensity <= 0) return;
    const buttons = document.querySelectorAll<HTMLElement>(
      '.playControls .skipControl, .playControls .playControl, .playControls .shuffleControl, .playControls .repeatControl, .playControls .volume__button, .playControls .playbackSoundBadge__showQueue, .playControls button.ouwave-lyrics-circle.bottom',
    );
    if (buttons.length === 0) return;

    const bgLayer = document.getElementById('ouwave-custom-bg-layer');
    const bgVideo = bgLayer?.querySelector<HTMLVideoElement>('.ow-bg-video');
    const bgImgDiv = bgLayer?.querySelector<HTMLDivElement>('.ow-bg-img');
    const bgDimEl = bgLayer?.querySelector<HTMLDivElement>('.ow-bg-dim');

    let brightnessMul = 1;
    let dimAlpha = 0;
    if (bgLayer) {
      const filterEl = bgVideo ?? bgImgDiv;
      if (filterEl) {
        const bm = /brightness\(([0-9.]+)%\)/.exec(filterEl.style.filter);
        if (bm) brightnessMul = Number(bm[1]) / 100;
      }
      if (bgDimEl) {
        const dm = /rgba?\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\)/.exec(bgDimEl.style.backgroundColor);
        if (dm) dimAlpha = Number(dm[1]);
      }
    }

    if (bgImgDiv && !bgVideo) {
      const match = /url\(["']?([^"')]+)["']?\)/.exec(bgImgDiv.style.backgroundImage);
      const rawUrl = match ? match[1].replace(/%22/g, '"') : '';
      if (rawUrl && rawUrl !== this.cachedBgSrc) {
        this.cachedBgSrc = rawUrl;
        this.cachedBgImgLoaded = false;
        const img = new Image();
        img.onload = () => {
          if (this.cachedBgSrc === rawUrl) {
            this.cachedBgImgLoaded = true;
            this.updateBottomBarContrast();
          }
        };
        img.src = rawUrl;
        this.cachedBgImg = img;
      }
    } else if (!bgImgDiv) {
      this.cachedBgSrc = '';
      this.cachedBgImg = null;
      this.cachedBgImgLoaded = false;
    }

    const bgElRect = (bgVideo ?? bgImgDiv)?.getBoundingClientRect() ?? null;

    for (const btn of buttons) {
      const rect = btn.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;

      // 1. Prefer opaque foreground elements/images scrolling right behind the glass bar
      let lum = this.sampleDomLuminance(rect);
      // 2. If page is transparent over custom wallpaper, sample the exact wallpaper crop under this button
      if (lum === null && bgElRect) {
        if (bgVideo && bgVideo.readyState >= 2) {
          lum = this.sampleMediaLuminance(
            bgVideo,
            bgVideo.videoWidth,
            bgVideo.videoHeight,
            bgElRect,
            rect,
            brightnessMul,
            dimAlpha,
          );
        } else if (this.cachedBgImg && this.cachedBgImgLoaded) {
          lum = this.sampleMediaLuminance(
            this.cachedBgImg,
            this.cachedBgImg.naturalWidth,
            this.cachedBgImg.naturalHeight,
            bgElRect,
            rect,
            brightnessMul,
            dimAlpha,
          );
        }
      }
      // 3. Fallback to site theme luminance
      if (lum === null) {
        lum = this.theme === 'light' ? 0.94 : 0.06;
      }

      const prev = btn.getAttribute('data-ow-icon-tone') === 'light' ? 'light' : 'dark';
      const next = prev === 'light' ? (lum < 0.44 ? 'dark' : 'light') : lum > 0.56 ? 'light' : 'dark';
      if (btn.getAttribute('data-ow-icon-tone') !== next) {
        btn.setAttribute('data-ow-icon-tone', next);
      }
    }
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
    (doc.head || doc.documentElement).appendChild(style);
  }

  private apply(): void {
    if (this.config.intensity <= 0) {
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
      if (this.contrastTimer !== null) {
        clearInterval(this.contrastTimer);
        this.contrastTimer = null;
      }
      if (this.scrollBound) {
        window.removeEventListener('scroll', this.handleScrollOrResize, true);
        window.removeEventListener('resize', this.handleScrollOrResize);
        this.scrollBound = false;
      }
      if (this.scrollRaf !== null) {
        cancelAnimationFrame(this.scrollRaf);
        this.scrollRaf = null;
      }
      document
        .querySelectorAll('.playControls [data-ow-icon-tone]')
        .forEach((el) => el.removeAttribute('data-ow-icon-tone'));
      return;
    }

    const params = computeLiquidGlassParams(this.config);
    const dispKey = `${params.refract.toFixed(2)}|${params.cornerRadius}`;
    if (this.cachedDispKey !== dispKey) {
      this.cachedDispUrl = buildDisplacementMapDataUrl(params.refract, params.cornerRadius);
      this.cachedDispKey = dispKey;
    }

    const svgMarkup = buildSvgMarkup(this.cachedDispUrl, params);
    const css = buildPageGlassCss(params, this.theme, this.oled);
    this.applyToDoc(document, css, svgMarkup);

    const webi = getWebiDoc();
    if (webi) this.applyToDoc(webi, css, svgMarkup);

    this.updateBottomBarContrast();
    if (!this.scrollBound) {
      this.scrollBound = true;
      window.addEventListener('scroll', this.handleScrollOrResize, { capture: true, passive: true });
      window.addEventListener('resize', this.handleScrollOrResize, { passive: true });
    }
    if (this.contrastTimer === null) {
      this.contrastTimer = window.setInterval(() => {
        this.updateBottomBarContrast();
      }, 260);
    }

    if (this.iframeTimer === null) {
      this.iframeTimer = window.setInterval(() => {
        if (this.config.intensity <= 0) return;
        const doc = getWebiDoc();
        if (doc && !doc.getElementById(STYLE_ID)) {
          const p = computeLiquidGlassParams(this.config);
          this.applyToDoc(doc, buildPageGlassCss(p, this.theme, this.oled), buildSvgMarkup(this.cachedDispUrl, p));
        }
      }, 1200);
    }
  }
}
