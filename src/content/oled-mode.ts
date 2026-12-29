import type { SiteTheme } from './theme';

const OLED_STYLE_ID = 'ouwave-oled-style';

const OLED_CSS = `
  :root,
  html,
  body,
  .theme-dark,
  [data-theme="dark"] {
    --background-base: #000000 !important;
    --background-surface: #000000 !important;
    --background-highlight: #0d0d0d !important;
    --background-elevated: #050505 !important;
    --surface-base: #000000 !important;
    --surface-color: #000000 !important;
    --surface-elevated: #050505 !important;
    --sc-color-bg: #000000 !important;
    --sc-color-surface: #000000 !important;
    --sc-color-surface-elevated: #0a0a0a !important;
  }

  html,
  body,
  #app,
  #content,
  .l-container,
  .l-main,
  .l-fluid-fixed,
  .l-inner-fullwidth,
  .l-collection,
  .l-listen-wrapper,
  .l-listen-hero,
  .collection,
  .collection__section,
  .discover__main,
  .discover__section,
  .stream,
  .stream__main,
  .streamSidebar,
  .l-sidebar-right,
  .sidebarModule,
  .userNetwork,
  .profileHeader,
  .settingsPage,
  .settingsForm,
  .mixedSelectionModule,
  .commentForm__wrapper,
  main,
  aside {
    background-color: #000000 !important;
    background-image: none;
  }

  /* Keep cards, tiles, titles, hero badges & like buttons seamless with ZERO solid black boxes */
  .sc-background-light,
  .sc-background-dark,
  .sound,
  .soundList__item,
  .trackItem,
  .playableTile,
  .playableTile__description,
  .listenDetails,
  .listenEngagement,
  .soundTitle__title,
  .soundTitle__title > span,
  .soundTitle__titleHeroContainer,
  .soundTitle__usernameHeroContainer,
  .soundTitle__usernameHero,
  .soundTitle__tagContainer,
  .soundTitle__secondary,
  .g-type-shrinkwrap-inline,
  .g-type-shrinkwrap-inline::before,
  .g-type-shrinkwrap-inline::after,
  .g-type-shrinkwrap-inline > span,
  .g-type-shrinkwrap-inline > a,
  .g-type-shrinkwrap-large-secondary,
  .soundTitle__title::before,
  .soundTitle__username::before,
  .soundTitle__usernameHero a,
  .playlistTrackCount,
  .genericTrackCount,
  .genericTrackCount.m-active,
  .fullHero__title,
  .fullHero__username,
  .fullHero__tracksSummary,
  .fullListenHero__info,
  .systemPlaylistDetails__trackCount,
  .sc-label-private,
  .listenEngagement__footer,
  .playControls .playbackSoundBadge__like,
  .playControls .playbackSoundBadge__follow,
  .playControls .ouwave-badge-like {
    background-color: transparent !important;
  }

  header.header,
  .header,
  .header__inner,
  .playControls,
  .playControls__bg,
  .playControls__inner,
  .playControls__elements,
  .dropdownMenu,
  .dropdownContent,
  .headerMenu,
  .modal__modal,
  .g-popup,
  .queue,
  .queue__panel,
  .queueItemView {
    background-color: #000000 !important;
  }

  .header {
    border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
  }

  .playControls,
  .playControls__inner {
    border-top: 1px solid rgba(255, 255, 255, 0.08) !important;
  }

  /* Transparent wrappers so round buttons never show black squares over glass/wallpapers */
  .playControls .playControls__volume,
  .playControls .playControls__repeat,
  .playControls .playControls__shuffle,
  .playControls .playControls__queue,
  .playControls .playControls__castControl,
  .playControls .playControls__control,
  .playControls .volume,
  .playControls .volume__iconWrapper {
    background-color: transparent !important;
    border-color: transparent !important;
    box-shadow: none !important;
  }

  /* Seamless #000000 backgrounds for bottom-bar buttons when Liquid Glass is OFF (low specificity via :where so Liquid Glass always overrides) */
  .playControls .skipControl,
  .playControls .shuffleControl,
  .playControls .repeatControl,
  .playControls .volume__button,
  .playControls .volume__sliderWrapper,
  .playControls .playbackSoundBadge__actions button,
  .playControls .playbackSoundBadge__actions a,
  .playControls .playbackSoundBadge__showQueue,
  .playControls button:where(:not(.playControl):not(.playbackSoundBadge__like):not(.ouwave-badge-like):not([class*='ouwave-'])),
  .playControls__elements button:where(:not(.playControl):not(.playbackSoundBadge__like):not(.ouwave-badge-like):not([class*='ouwave-'])),
  .playControls .sc-button:where(:not(.playControl):not(.playbackSoundBadge__like):not(.ouwave-badge-like):not([class*='ouwave-'])),
  .playControls .sc-button-icon:where(:not(.playControl):not(.playbackSoundBadge__like):not(.ouwave-badge-like):not([class*='ouwave-'])) {
    background-color: #000000 !important;
    border-color: transparent !important;
    box-shadow: none !important;
  }

  .playControls .volume__sliderBackground {
    background-color: #262626 !important;
  }

  .playControls .volume__sliderWrapper:focus-within,
  .playControls .volume.expanded .volume__sliderWrapper {
    background-color: #050505 !important;
    border: 1px solid rgba(255, 255, 255, 0.12) !important;
  }

  .playControls button:where(:not(.playControl):not([class*='ouwave-'])):hover,
  .playControls .playbackSoundBadge__actions button:hover,
  .playControls .playbackSoundBadge__showQueue:hover,
  .playControls .volume__button:hover {
    background-color: #141414 !important;
  }

  .playControls :where(button[class*='ouwave-']) {
    background-color: #000000 !important;
  }

  .playControls :where(button[class*='ouwave-']):hover {
    background-color: #141414 !important;
  }

  .g-tabs {
    border-bottom-color: rgba(255, 255, 255, 0.1) !important;
  }

  .trackItem:hover,
  .queueItemView:hover,
  .dropdownMenu a:hover,
  .headerMenu__link:hover {
    background-color: #0d0d0d !important;
  }
`;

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
 * Pure #000000 OLED dark-theme override for SoundCloud and same-origin track iframes.
 * Automatically steps back when the site is switched to light theme.
 */
export class OledModeController {
  private enabled = false;
  private theme: SiteTheme = 'dark';
  private iframeTimer: number | null = null;

  setState(enabled: boolean, theme: SiteTheme): void {
    this.enabled = enabled;
    this.theme = theme;
    this.apply();
  }

  private isActive(): boolean {
    return this.enabled && this.theme === 'dark';
  }

  private inject(doc: Document): void {
    if (doc.getElementById(OLED_STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = OLED_STYLE_ID;
    style.textContent = OLED_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }

  private remove(doc: Document): void {
    doc.getElementById(OLED_STYLE_ID)?.remove();
  }

  private apply(): void {
    const active = this.isActive();
    if (active) {
      this.inject(document);
      const webi = getWebiDoc();
      if (webi) this.inject(webi);
      if (this.iframeTimer === null) {
        this.iframeTimer = window.setInterval(() => {
          if (!this.isActive()) return;
          const doc = getWebiDoc();
          if (doc) this.inject(doc);
        }, 1200);
      }
    } else {
      this.remove(document);
      const webi = getWebiDoc();
      if (webi) this.remove(webi);
      if (this.iframeTimer !== null) {
        clearInterval(this.iframeTimer);
        this.iframeTimer = null;
      }
    }
  }
}
