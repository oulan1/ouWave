const AD_STYLE_ID = 'ouwave-adblock-style';

const AD_BLOCK_CSS = `
  /* SoundCloud visual ads, upsell banners & Artist/Next Pro promos */
  .homeCreditTracker,
  .sidebarModule:has(iframe[title="Artist tools"]),
  .sidebarModule:has(iframe[src*="credit-tracker"]),
  iframe[title="Artist tools"],
  iframe[src*="/embeds/credit-tracker"],
  .l-product-banners,
  .bannerAd,
  .adBanner,
  .promotionalBanner,
  .header__upsell,
  .header__upsellWrapper,
  .header__proUpsell,
  .upsellBanner,
  .goPlusBanner,
  .sidebarModule.goPlus,
  .sidebarModule.mobileApps,
  .l-ad-wrapper,
  .adSlot,
  .soundBadge.isPromoted,
  .audibleTile.isPromoted,
  .streamContext__ad,
  [data-testid='ad-banner'],
  [data-testid='upsell-banner'],
  [id^='google_ads_iframe'],
  iframe[id^='google_ads_'],
  iframe[src*='doubleclick.net'],
  iframe[src*='googlesyndication.com'],
  a[href*='/pro?ref='],
  a[href*='/checkout/'],
  a[href*='/try-next-pro'],
  a[href*='/for-artists/plans'] {
    display: none !important;
  }
`;

const PROMO_TEXT_RE =
  /^(Try Next Pro|Try Artist Pro|Попробовать Next Pro|Попробовать Artist Pro|Go\+?\s+ad-free|Upgrade to|Get unlimited uploads|Безлимитная загрузка|Unlock Artist tools.*)$/i;

const ARTIST_TOOLS_RE = /^(ARTIST TOOLS|ИНСТРУМЕНТЫ АРТИСТА|Unlock Artist tools from)/i;

const PROMOTED_BADGE_RE = /^(Promoted|Sponsored|Реклама|Продвигается)$/i;

/**
 * Clean toggleable ad & promo blocker for SoundCloud (never touches ouWave widgets or music).
 */
export class SoundCloudAdBlocker {
  private enabled = false;
  private observer: MutationObserver | null = null;
  private hiddenEls = new Set<HTMLElement>();
  private scanTimer: number | null = null;

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) this.start();
    else this.stop();
  }

  private ensureStyle(): void {
    if (document.getElementById(AD_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = AD_STYLE_ID;
    style.textContent = AD_BLOCK_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  private hideElement(el: HTMLElement): void {
    if (el.closest('#ouwave-wave-host, #ouwave-eq-host, #ouwave-karaoke-host')) return;
    if (el.getAttribute('data-ouwave-ad-hidden') === '1') return;
    el.setAttribute('data-ouwave-ad-hidden', '1');
    el.style.setProperty('display', 'none', 'important');
    this.hiddenEls.add(el);
  }

  private scan(): void {
    if (!this.enabled) return;

    // 1. Hide header upsell links matching "Try Artist Pro" / "Try Next Pro"
    document
      .querySelectorAll<HTMLElement>('header a, header button, .banner, .l-inner-fullwidth > div')
      .forEach((el) => {
        const txt = el.textContent?.trim() ?? '';
        if (txt && txt.length <= 40 && PROMO_TEXT_RE.test(txt)) {
          this.hideElement(el);
        }
      });

    // 1b. Hide the entire "ARTIST TOOLS / Unlock Artist tools from $3.25/month" sidebar promo card
    document
      .querySelectorAll<HTMLElement>('.sidebarModule, aside section, .l-sidebar-right > div, [class*="artistTools" i], [class*="upsell" i]')
      .forEach((box) => {
        if (box.getAttribute('data-ouwave-ad-hidden') === '1') return;
        const txt = (box.textContent ?? '').trim();
        if (txt.length > 0 && txt.length < 400 && (ARTIST_TOOLS_RE.test(txt) || /Unlock Artist tools/i.test(txt))) {
          this.hideElement(box);
        }
      });

    // Fallback: locate the heading or purple strip directly and hide its enclosing card
    document.querySelectorAll<HTMLElement>('h2, h3, span, a, p, div').forEach((el) => {
      if (el.children.length > 2) return;
      const txt = (el.textContent ?? '').trim();
      if (!txt || txt.length > 60) return;
      if (ARTIST_TOOLS_RE.test(txt)) {
        const card = el.closest<HTMLElement>('.sidebarModule, article, section, [class*="module" i]') ?? el.parentElement;
        if (card && card !== document.body && card !== document.documentElement && (card.textContent ?? '').length < 500) {
          this.hideElement(card);
        } else {
          this.hideElement(el);
        }
      }
    });

    // 2. Hide promoted feed/stream items labeled "Promoted" / "Sponsored" / "Реклама"
    document
      .querySelectorAll<HTMLElement>('.soundList__item, .stream__item, .searchList__item')
      .forEach((card) => {
        const badges = card.querySelectorAll<HTMLElement>('span, div');
        for (const b of badges) {
          if (b.children.length > 0) continue;
          const txt = b.textContent?.trim() ?? '';
          if (PROMOTED_BADGE_RE.test(txt)) {
            this.hideElement(card);
            break;
          }
        }
      });

    // 3. Auto-dismiss promotional Go+ / Artist Pro overlay popups
    document.querySelectorAll<HTMLElement>('.modal__modal').forEach((modal) => {
      const txt = modal.textContent ?? '';
      if (/Try Artist Pro|Try Next Pro|SoundCloud Go\+|upgrade your plan/i.test(txt)) {
        const closeBtn = modal.querySelector<HTMLButtonElement>(
          '.modal__closeButton, button[aria-label="Close"], button[aria-label="Закрыть"]',
        );
        closeBtn?.click();
      }
    });
  }

  private start(): void {
    this.ensureStyle();
    this.scan();

    this.observer = new MutationObserver(() => {
      if (this.scanTimer !== null) return;
      this.scanTimer = window.setTimeout(() => {
        this.scanTimer = null;
        this.scan();
      }, 350);
    });
    if (document.body) {
      this.observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  private stop(): void {
    if (this.scanTimer !== null) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
    this.observer?.disconnect();
    this.observer = null;
    document.getElementById(AD_STYLE_ID)?.remove();
    for (const el of this.hiddenEls) {
      el.removeAttribute('data-ouwave-ad-hidden');
      el.style.removeProperty('display');
    }
    this.hiddenEls.clear();
  }
}
