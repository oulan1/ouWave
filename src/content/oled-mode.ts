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
  .sc-background-light,
  .sc-background-dark,
  .mixedSelectionModule,
  .sound,
  .soundList__item,
  .trackItem,
  .playableTile,
  .listenDetails,
  .listenEngagement,
  .commentForm__wrapper,
  main,
  aside {
    background-color: #000000 !important;
    background-image: none;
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
