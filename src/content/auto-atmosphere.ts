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

export const SHARED_TRANSPARENT_SELECTORS = `
  html,
  html body,
  html body #app,
  html body #content,
  html body #main,
  html body #navigation-shell-right-side-container,
  html body iframe.webiIframeV2Layout,
  html body iframe.webiIframe,
  html body .l-container,
  html body .l-main,
  html body .l-fluid-fixed,
  html body .l-inner-fullwidth,
  html body .l-collection,
  html body .l-listen-wrapper,
  html body .l-listen-hero,
  html body .l-listen-hero-upsell,
  html body .l-about-main,
  html body .l-about-rows,
  html body .l-about-row,
  html body .l-about-top,
  html body .l-about-left,
  html body .l-about-right,
  html body .l-listen__mainContent,
  html body .l-sidebar-right,
  html body .l-footer,
  html body .collection,
  html body .collection__section,
  html body .discover__main,
  html body .discover__section,
  html body .stream,
  html body .stream__main,
  html body .streamSidebar,
  html body .listenNetworkSidebar,
  html body .listenEngagement,
  html body .listenEngagement__footer,
  html body .listenDetails,
  html body .listenDetails__partialInfo,
  html body .listenDetails__trackList,
  html body .listenArtworkInfo,
  html body .trackList,
  html body .trackList__list,
  html body .trackList__item,
  html body .systemPlaylist__info,
  html body .systemPlaylistDetails__trackCount,
  html body .sidebarModule,
  html body .commentForm__wrapper,
  html body .settingsPage,
  html body .settingsForm,
  html body .sc-background-light,
  html body .sc-background-dark,
  html body .sc-background-black,
  html body .sc-label-private,
  html body .mixedSelectionModule,
  html body .playableTile,
  html body .playableTile__description,
  html body .playableTile__mainHeading,
  html body .playableTile__usernameHeading,
  html body .sound,
  html body .sound__body,
  html body .soundList__item,
  html body .trackItem,
  html body .trackItem__content,
  html body .soundTitle__title,
  html body .soundTitle__title > span,
  html body .soundTitle__titleHeroContainer,
  html body .soundTitle__usernameHeroContainer,
  html body .soundTitle__usernameHero,
  html body .soundTitle__tagContainer,
  html body .soundTitle__secondary,
  html body .g-type-shrinkwrap-inline,
  html body .g-type-shrinkwrap-inline::before,
  html body .g-type-shrinkwrap-inline::after,
  html body .g-type-shrinkwrap-inline > span,
  html body .g-type-shrinkwrap-inline > a,
  html body .g-type-shrinkwrap-large-secondary,
  html body .soundTitle__title::before,
  html body .soundTitle__username::before,
  html body .soundTitle__usernameHero a,
  html body .soundTitle__usernameHero > a::before,
  html body .playlistTrackCount,
  html body .genericTrackCount,
  html body .genericTrackCount.m-active,
  html body .fullHero__title,
  html body .fullHero__username,
  html body .fullHero__info,
  html body .fullHero__tracksSummary,
  html body .fullListenHero__info,
  html body .playControls .playbackSoundBadge,
  html body .playControls .playbackSoundBadge__actions,
  html body .playControls .playbackSoundBadge__like,
  html body .playControls .playbackSoundBadge__follow,
  html body .playControls .ouwave-badge-like,
  html body aside[aria-label="Track sidebar"],
  html body main,
  html body aside
`;

const HERO_BADGE_GLASS_CSS = `
  html body .genericTrackCount,
  html body .genericTrackCount.m-active {
    background-color: rgba(255, 255, 255, 0.14) !important;
    border: 1px solid rgba(255, 255, 255, 0.22) !important;
    backdrop-filter: blur(10px) saturate(1.2) !important;
    -webkit-backdrop-filter: blur(10px) saturate(1.2) !important;
  }
  html body iframe.webiIframeV2Layout,
  html body iframe.webiIframe {
    color-scheme: normal !important;
    background: transparent !important;
  }
`;

const TRANSPARENT_ATM_CSS = `
  ${SHARED_TRANSPARENT_SELECTORS} {
    background-color: transparent !important;
    background-image: none !important;
  }
  ${HERO_BADGE_GLASS_CSS}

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

function buildIframeAtmosphereCss(palette: WavePalette, theme: SiteTheme, oled: boolean): string {
  const grad = buildAmbientGradient(palette, theme, oled);
  const bgFallback = theme === 'light' ? '#f5f6fa' : oled ? '#000000' : '#09090c';
  // Preserve section[aria-label="Track header"] so SC's colored cover-art hero behind the waveform stays intact!
  return `
    html {
      color-scheme: normal !important;
      background-color: ${bgFallback} !important;
      background-image: ${grad} !important;
      background-attachment: fixed !important;
      background-size: cover !important;
    }
    html body,
    html body #navigation-shell-right-side-container,
    html body main#main,
    html body main,
    html body aside[aria-label="Track sidebar"],
    html body main > div,
    html body main > div > div:not([aria-label="Track header"]) {
      background-color: transparent !important;
      background-image: none !important;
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
  const pAlpha = oled ? 0.34 : 0.4;
  const sAlpha = oled ? 0.26 : 0.32;
  const aAlpha = oled ? 0.2 : 0.26;
  const baseTop = oled ? 'rgba(0, 0, 0, 0.94)' : 'rgba(11, 11, 14, 0.9)';
  const baseBot = oled ? 'rgba(0, 0, 0, 0.96)' : 'rgba(7, 7, 10, 0.94)';
  return [
    `radial-gradient(circle at 16% 18%, rgba(${p}, ${pAlpha}) 0%, rgba(${p}, 0) 56%)`,
    `radial-gradient(circle at 86% 22%, rgba(${s}, ${sAlpha}) 0%, rgba(${s}, 0) 52%)`,
    `radial-gradient(circle at 48% 92%, rgba(${a}, ${aAlpha}) 0%, rgba(${a}, 0) 58%)`,
    `linear-gradient(165deg, ${baseTop} 0%, ${baseBot} 100%)`,
  ].join(', ');
}

function insertStyleAfterOled(doc: Document, id: string, css: string): void {
  let style = doc.getElementById(id) as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = id;
  }
  if (style.textContent !== css) style.textContent = css;
  const head = doc.head || doc.documentElement;
  const lgStyle = doc.getElementById('ouwave-liquid-glass-style');
  if (lgStyle && lgStyle.parentNode === head) {
    head.insertBefore(style, lgStyle);
  } else {
    head.appendChild(style);
  }
}

/**
 * Apple Music-style ambient page background driven by the active track's cover palette.
 * Injects transparency into BOTH top frame and same-origin webiIframe track pages so the
 * single ambient layer shines seamlessly across the whole site.
 */
export class AutoAtmosphereController {
  private enabled = false;
  private activeSlot = 0;
  private lastSignature = '';
  private lastIframeCss = '';
  private iframeTimer: number | null = null;

  setState(
    enabled: boolean,
    palette: WavePalette,
    theme: SiteTheme,
    oled: boolean,
  ): void {
    this.enabled = enabled;
    if (!enabled) {
      document.getElementById(LAYER_ID)?.remove();
      document.getElementById(STYLE_ID)?.remove();
      const webi = getWebiDoc();
      webi?.getElementById(STYLE_ID)?.remove();
      if (this.iframeTimer !== null) {
        clearInterval(this.iframeTimer);
        this.iframeTimer = null;
      }
      this.lastSignature = '';
      return;
    }

    insertStyleAfterOled(document, STYLE_ID, TRANSPARENT_ATM_CSS);
    const iframeCss = buildIframeAtmosphereCss(palette, theme, oled);
    const webi = getWebiDoc();
    if (webi) insertStyleAfterOled(webi, STYLE_ID, iframeCss);

    if (this.iframeTimer === null) {
      this.iframeTimer = window.setInterval(() => {
        if (!this.enabled) return;
        const doc = getWebiDoc();
        if (doc && this.lastIframeCss) {
          insertStyleAfterOled(doc, STYLE_ID, this.lastIframeCss);
        }
      }, 1000);
    }
    this.lastIframeCss = iframeCss;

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
    void nextPane.offsetWidth;
    nextPane.classList.add('active');
    prevPane.classList.remove('active');
    this.activeSlot = nextSlot;
  }
}
