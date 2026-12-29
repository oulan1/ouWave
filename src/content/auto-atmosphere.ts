import type { SiteTheme } from './theme';
import type { WavePalette } from './wave/palette';

const LAYER_ID = 'ouwave-atmosphere-layer';
const STYLE_ID = 'ouwave-atmosphere-style';

function hexToRgb(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '255, 85, 0';
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

const TRANSPARENT_ATM_CSS = `
  html,
  body,
  #app,
  #content,
  .l-container,
  .l-main,
  .l-fluid-fixed,
  .l-inner-fullwidth,
  .l-collection,
  .collection,
  .collection__section,
  .discover__main,
  .discover__section,
  .stream,
  .stream__main,
  .streamSidebar,
  .l-sidebar-right,
  .settingsPage,
  .sc-background-light,
  .sc-background-dark,
  .mixedSelectionModule,
  .playableTile,
  .playableTile__description,
  .playableTile__mainHeading,
  .playableTile__usernameHeading,
  .sound,
  .sound__body,
  .soundList__item,
  .trackItem,
  .trackItem__content,
  .soundTitle__title,
  .soundTitle__titleHeroContainer,
  .soundTitle__usernameHeroContainer,
  .soundTitle__tagContainer,
  .soundTitle__secondary,
  .fullHero__title,
  .fullHero__username,
  .fullHero__info,
  .fullListenHero__info,
  .listenDetails,
  .listenArtworkInfo,
  .systemPlaylist__info,
  .systemPlaylistDetails__trackCount,
  .sc-label-private,
  .playControls .playbackSoundBadge__like,
  .playControls .playbackSoundBadge__follow,
  .playControls .ouwave-badge-like,
  main,
  aside {
    background-color: transparent !important;
    background-image: none !important;
  }

  #${LAYER_ID} {
    position: fixed;
    inset: 0;
    z-index: -2;
    pointer-events: none;
    overflow: hidden;
    transition: background-color 0.8s ease;
  }
  #${LAYER_ID} .ow-atm-pane {
    position: absolute;
    inset: -12%;
    opacity: 0;
    transition: opacity 1.2s ease;
    will-change: opacity;
  }
  #${LAYER_ID} .ow-atm-pane.active {
    opacity: 1;
  }
`;

function buildAmbientGradient(palette: WavePalette, theme: SiteTheme, oled: boolean): string {
  const p = hexToRgb(palette.primary);
  const s = hexToRgb(palette.secondary);
  const a = hexToRgb(palette.accent);
  if (theme === 'light') {
    return [
      `radial-gradient(circle at 18% 16%, rgba(${p}, 0.24) 0%, rgba(${p}, 0) 52%)`,
      `radial-gradient(circle at 84% 24%, rgba(${s}, 0.20) 0%, rgba(${s}, 0) 50%)`,
      `radial-gradient(circle at 52% 88%, rgba(${a}, 0.18) 0%, rgba(${a}, 0) 56%)`,
      `linear-gradient(160deg, rgba(248, 249, 252, 0.94) 0%, rgba(240, 242, 247, 0.9) 100%)`,
    ].join(', ');
  }
  const pAlpha = oled ? 0.26 : 0.34;
  const sAlpha = oled ? 0.2 : 0.28;
  const aAlpha = oled ? 0.16 : 0.22;
  const baseTop = oled ? 'rgba(0, 0, 0, 0.96)' : 'rgba(11, 11, 14, 0.92)';
  const baseBot = oled ? 'rgba(0, 0, 0, 0.98)' : 'rgba(7, 7, 10, 0.96)';
  return [
    `radial-gradient(circle at 16% 18%, rgba(${p}, ${pAlpha}) 0%, rgba(${p}, 0) 54%)`,
    `radial-gradient(circle at 86% 22%, rgba(${s}, ${sAlpha}) 0%, rgba(${s}, 0) 50%)`,
    `radial-gradient(circle at 48% 92%, rgba(${a}, ${aAlpha}) 0%, rgba(${a}, 0) 58%)`,
    `linear-gradient(165deg, ${baseTop} 0%, ${baseBot} 100%)`,
  ].join(', ');
}

/**
 * Apple Music-style ambient page background driven by the active track's cover palette.
 * Disabled by default; blends cleanly behind Liquid Glass and beneath custom wallpapers.
 */
export class AutoAtmosphereController {
  private activeSlot = 0;
  private lastSignature = '';

  setState(
    enabled: boolean,
    palette: WavePalette,
    theme: SiteTheme,
    oled: boolean,
  ): void {
    if (!enabled) {
      document.getElementById(LAYER_ID)?.remove();
      document.getElementById(STYLE_ID)?.remove();
      this.lastSignature = '';
      return;
    }

    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = TRANSPARENT_ATM_CSS;
    }
    const customBgStyle = document.getElementById('ouwave-custom-bg-style');
    if (!style.isConnected) {
      if (customBgStyle?.parentNode) {
        customBgStyle.parentNode.insertBefore(style, customBgStyle);
      } else {
        (document.head || document.documentElement).appendChild(style);
      }
    }

    let layer = document.getElementById(LAYER_ID) as HTMLDivElement | null;
    if (!layer) {
      layer = document.createElement('div');
      layer.id = LAYER_ID;
      layer.setAttribute('aria-hidden', 'true');
      const p0 = document.createElement('div');
      p0.className = 'ow-atm-pane active';
      const p1 = document.createElement('div');
      p1.className = 'ow-atm-pane';
      layer.appendChild(p0);
      layer.appendChild(p1);
      (document.body || document.documentElement).prepend(layer);
      this.activeSlot = 0;
      this.lastSignature = '';
    }

    layer.style.backgroundColor = theme === 'light' ? '#f5f6fa' : oled ? '#000000' : '#09090c';

    const sig = `${palette.primary}|${palette.secondary}|${palette.accent}|${theme}|${oled ? 1 : 0}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    const panes = layer.querySelectorAll<HTMLDivElement>('.ow-atm-pane');
    if (panes.length < 2) return;

    const nextSlot = this.activeSlot === 0 ? 1 : 0;
    const prevPane = panes[this.activeSlot];
    const nextPane = panes[nextSlot];
    nextPane.style.background = buildAmbientGradient(palette, theme, oled);
    // Force transition cleanly across panes for a smooth Apple Music crossfade
    void nextPane.offsetWidth;
    nextPane.classList.add('active');
    prevPane.classList.remove('active');
    this.activeSlot = nextSlot;
  }
}
