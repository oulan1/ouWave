/**
 * Verified ouWave supporters & developer (SoundCloud profile slugs, lowercase).
 */
export const OUWAVE_DEVELOPERS = new Set<string>(['neketke']);
export const OUWAVE_SUPPORTERS = new Set<string>(['neketke', 'animej-top']);

const BADGE_STYLE_ID = 'ouwave-supporter-style';
const TOOLTIP_ID = 'ouwave-supporter-tooltip';

const TOOLTIP_TEXT = 'Этот пользователь поддержал создание ouWave';
const DEV_TOOLTIP_TEXT = 'Разработчик ouWave';
let badgeGradSeq = 0;

function makePurpleLogoSvg(): string {
  const gradId = `ow-sup-grad-${++badgeGradSeq}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="5 33 119 57" preserveAspectRatio="xMidYMid meet" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="${gradId}" x1="6" y1="34" x2="123" y2="89" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#A855F7" />
      <stop offset="55%" stop-color="#8B5CF6" />
      <stop offset="100%" stop-color="#6D28D9" />
    </linearGradient>
  </defs>
  <g fill="url(#${gradId})">
    <rect x="6" y="70" width="5.5" height="19" rx="2.75" />
    <rect x="16" y="57" width="6" height="32" rx="3" />
    <rect x="26.5" y="61" width="6" height="28" rx="3" />
    <rect x="37" y="45" width="6" height="44" rx="3" />
    <rect x="47.5" y="42" width="6" height="47" rx="3" />
    <path d="M60.5 39.2C63.8 36.2 69.2 34 75.5 34C88.2 34 98.7 43.3 100.7 55.5C102.5 54.9 104.5 54.6 106.5 54.6C115.6 54.6 123 62.1 123 71.8C123 81.3 115.5 89 106 89H62C59.8 89 58 87.2 58 85V43.8C58 42.1 58.9 40.5 60.5 39.2Z" />
  </g>
</svg>`;
}

function makeEmeraldHammerSvg(): string {
  const gradId = `ow-dev-grad-${++badgeGradSeq}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="${gradId}" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#6EE7B7" />
      <stop offset="50%" stop-color="#10B981" />
      <stop offset="100%" stop-color="#047857" />
    </linearGradient>
  </defs>
  <g transform="translate(10.7 11.9) scale(0.88) rotate(45) translate(-11.5 -12.3)" fill="url(#${gradId})">
    <path d="M 2.3 7.6 C 4.2 3.2, 8.8 2.1, 14.3 3.4 C 15.6 3.7, 16.3 2.9, 17.1 2.2 L 19.6 2.2 C 20.4 2.2, 20.9 2.8, 20.9 3.6 L 20.9 7.8 C 20.9 8.6, 20.4 9.2, 19.6 9.2 L 17.1 9.2 C 16.3 9.2, 15.8 8.3, 14.9 8.3 C 14.2 8.3, 13.8 8.7, 13.8 9.6 L 9.4 9.6 C 9.4 7.3, 8.1 6.0, 5.7 6.4 C 4.3 6.6, 3.2 7.1, 2.3 7.6 Z" />
    <path d="M 9.4 10.9 H 13.8 V 21.1 A 1.5 1.5 0 0 1 12.3 22.6 H 10.9 A 1.5 1.5 0 0 1 9.4 21.1 Z" />
  </g>
</svg>`;
}

const EXCLUDED_ANCESTORS = [
  'header.header',
  'header[role="banner"]',
  '.header__inner',
  '.headerMenu',
  '.header__userNav',
  '.header__userNavMenu',
  '.header__userNavItem',
  '.header__moreMenu',
  '.dropdownMenu',
  '.dropdownContent',
  '.profileMenu',
  '.notifications',
  '.g-popup',
  '[role="menu"]',
  '[role="menuitem"]',
  'nav.header__navWrapper',
  '.header__navMenu',
  '.header__logo',
  '.profileTabs',
  '.g-tabs',
].join(', ');

const MENU_LABELS = new Set<string>([
  'profile',
  'профиль',
  'likes',
  'лайки',
  'playlists',
  'плейлисты',
  'following',
  'подписки',
  'followers',
  'подписчики',
  'tracks',
  'треки',
  'stations',
  'станции',
  'settings',
  'настройки',
  'sign out',
  'выйти',
]);

const BADGE_CSS = `
  .ouwave-supporter-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 29px;
    height: 14px;
    margin-left: 6px;
    vertical-align: middle;
    cursor: help !important;
    pointer-events: auto !important;
    position: relative;
    z-index: 50;
    flex-shrink: 0;
    line-height: 0;
    transition: transform 0.14s ease, filter 0.14s ease;
  }
  .ouwave-supporter-badge--large {
    width: 42px;
    height: 20px;
    margin-left: 9px;
  }
  .ouwave-supporter-badge--dev {
    width: 30px;
    height: 30px;
    margin-left: 9px;
  }
  .ouwave-supporter-badge svg {
    display: block;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .ouwave-supporter-badge:hover {
    transform: scale(1.14);
    filter: drop-shadow(0 0 7px rgba(168, 85, 247, 0.8));
  }
  .ouwave-supporter-badge--dev:hover {
    transform: scale(1.16) rotate(-8deg);
    filter: drop-shadow(0 0 8px rgba(16, 185, 129, 0.88));
  }
  a.ouwave-supporter-name,
  a.ouwave-supporter-name:link,
  a.ouwave-supporter-name:visited,
  a.ouwave-supporter-name:active,
  .ouwave-supporter-name {
    color: #c084fc !important;
    text-shadow: 0 0 8px rgba(168, 85, 247, 0.28);
    transition: color 0.14s ease, text-shadow 0.14s ease;
  }
  a.ouwave-supporter-name:hover,
  .ouwave-supporter-name:hover {
    color: #d8b4fe !important;
    text-shadow: 0 0 10px rgba(192, 132, 252, 0.55);
  }
  a.ouwave-dev-name,
  a.ouwave-dev-name:link,
  a.ouwave-dev-name:visited,
  a.ouwave-dev-name:active,
  .ouwave-dev-name {
    color: #4ade80 !important;
    text-shadow: 0 0 8px rgba(74, 222, 128, 0.32);
    transition: color 0.14s ease, text-shadow 0.14s ease;
  }
  a.ouwave-dev-name:hover,
  .ouwave-dev-name:hover {
    color: #86efac !important;
    text-shadow: 0 0 10px rgba(134, 239, 172, 0.6);
  }
  #${TOOLTIP_ID} {
    position: fixed !important;
    z-index: 2147483647 !important;
    display: block !important;
    pointer-events: none !important;
    padding: 7px 11px;
    border-radius: 7px;
    background: #171222;
    border: 1px solid rgba(168, 85, 247, 0.7);
    color: #f3e8ff;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.3;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55), 0 0 12px rgba(139, 92, 246, 0.28);
    white-space: nowrap;
    opacity: 0;
    visibility: hidden;
    transform: translateY(3px);
    transition: opacity 0.12s ease, transform 0.12s ease, visibility 0.12s ease;
  }
  #${TOOLTIP_ID}.visible {
    opacity: 1;
    visibility: visible;
    transform: translateY(0);
  }
  #${TOOLTIP_ID}.dev {
    background: #062117;
    border-color: rgba(16, 185, 129, 0.8);
    color: #d1fae5;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55), 0 0 12px rgba(16, 185, 129, 0.34);
  }
`;

function extractSupporterSlug(href: string | null): string | null {
  if (!href) return null;
  try {
    const parsed = new URL(href, location.origin);
    if (!parsed.hostname.includes('soundcloud.com')) return null;
    const path = parsed.pathname.replace(/^\/n(?=\/)/, '').replace(/\/+$/, '');
    const parts = path.split('/').filter(Boolean);
    if (parts.length !== 1) return null;
    const slug = parts[0].toLowerCase();
    return OUWAVE_SUPPORTERS.has(slug) ? slug : null;
  } catch {
    return null;
  }
}

function ensureStyleAndTooltip(doc: Document): HTMLElement {
  if (!doc.getElementById(BADGE_STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = BADGE_STYLE_ID;
    style.textContent = BADGE_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }
  let tip = doc.getElementById(TOOLTIP_ID);
  if (!tip) {
    tip = doc.createElement('div');
    tip.id = TOOLTIP_ID;
    tip.textContent = TOOLTIP_TEXT;
    (doc.body || doc.documentElement).appendChild(tip);
  }
  return tip;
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

export class SupporterBadges {
  private observer: MutationObserver | null = null;
  private observedDocs = new WeakSet<Document>();
  private scrollBoundDocs = new WeakSet<Document>();
  private scanTimer: number | null = null;

  start(): void {
    this.scanAll();
    this.observeDoc(document);
    window.setInterval(() => {
      const webi = getWebiDoc();
      if (webi) {
        this.observeDoc(webi);
        this.scanDoc(webi);
      }
    }, 1000);
  }

  private observeDoc(doc: Document): void {
    if (this.observedDocs.has(doc) || !doc.body) return;
    this.observedDocs.add(doc);
    const mo = new MutationObserver(() => {
      if (this.scanTimer !== null) return;
      this.scanTimer = window.setTimeout(() => {
        this.scanTimer = null;
        this.scanAll();
      }, 300);
    });
    mo.observe(doc.body, { childList: true, subtree: true });
    if (doc === document) this.observer = mo;
    if (!this.scrollBoundDocs.has(doc)) {
      this.scrollBoundDocs.add(doc);
      doc.addEventListener(
        'scroll',
        () => doc.getElementById(TOOLTIP_ID)?.classList.remove('visible'),
        { capture: true, passive: true },
      );
    }
  }

  scanAll(): void {
    this.scanDoc(document);
    const webi = getWebiDoc();
    if (webi) this.scanDoc(webi);
  }

  private isUsernameAnchor(a: HTMLAnchorElement): boolean {
    if (a.closest('#ouwave-wave-host, #ouwave-eq-host, #ouwave-karaoke-host')) return false;
    if (a.dataset.ouwaveSupporterChecked === '1') return false;
    // Skip avatar-only links, header/dropdown menus, nav tabs, and huge cards wrapping multiple lines
    const text = a.textContent?.trim() ?? '';
    if (!text || text.length > 48) return false;
    if (MENU_LABELS.has(text.toLowerCase())) return false;
    if (a.closest(EXCLUDED_ANCESTORS)) return false;
    if (a.querySelector('img, picture, canvas') && !a.querySelector('span')) return false;
    return true;
  }

  private bindTooltip(doc: Document, el: HTMLElement, isDev: boolean, hideOnClick = false): void {
    const showTip = () => {
      if (!el.isConnected) return;
      const tip = ensureStyleAndTooltip(doc);
      tip.textContent = isDev ? DEV_TOOLTIP_TEXT : TOOLTIP_TEXT;
      tip.classList.toggle('dev', isDev);
      const r = el.getBoundingClientRect();
      tip.classList.add('visible');
      const tipW = tip.offsetWidth || 270;
      const tipH = tip.offsetHeight || 32;
      const winW = (doc.defaultView ?? window).innerWidth;
      const minTopForAbove = doc === document ? tipH + 58 : tipH + 10;
      const left = Math.max(8, Math.min(winW - tipW - 8, r.left + r.width / 2 - tipW / 2));
      const top = r.top >= minTopForAbove ? r.top - tipH - 8 : r.bottom + 8;
      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = `${Math.round(top)}px`;
    };
    const hideTip = () => {
      doc.getElementById(TOOLTIP_ID)?.classList.remove('visible');
    };

    el.addEventListener('pointerenter', showTip);
    el.addEventListener('mouseenter', showTip);
    el.addEventListener('pointerleave', hideTip);
    el.addEventListener('mouseleave', hideTip);
    if (hideOnClick) {
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        hideTip();
      });
    } else {
      el.addEventListener('click', hideTip);
    }
  }

  private createBadge(doc: Document, isLarge: boolean, isDev: boolean): HTMLSpanElement {
    ensureStyleAndTooltip(doc);
    const badge = doc.createElement('span');
    badge.className = isDev
      ? 'ouwave-supporter-badge ouwave-supporter-badge--dev'
      : isLarge
        ? 'ouwave-supporter-badge ouwave-supporter-badge--large'
        : 'ouwave-supporter-badge';
    badge.setAttribute('role', 'img');
    badge.setAttribute('aria-label', isDev ? DEV_TOOLTIP_TEXT : TOOLTIP_TEXT);
    badge.innerHTML = isDev ? makeEmeraldHammerSvg() : makePurpleLogoSvg();
    this.bindTooltip(doc, badge, isDev, true);
    return badge;
  }

  private attachBadge(doc: Document, anchor: HTMLAnchorElement, slug: string): void {
    const isDev = OUWAVE_DEVELOPERS.has(slug);
    const insideProfileHeading = Boolean(anchor.closest('.profileHeaderInfo__userName, h1'));
    if (insideProfileHeading) {
      // Badge icon ONLY on the user's profile heading
      if (anchor.nextElementSibling?.classList.contains('ouwave-supporter-badge')) return;
      if (anchor.querySelector('.ouwave-supporter-badge')) return;
      anchor.after(this.createBadge(doc, true, isDev));
      return;
    }

    // Everywhere else (tracks, playlists, feed, cards, comments): colored nickname ONLY!
    const nameCls = isDev ? 'ouwave-dev-name' : 'ouwave-supporter-name';
    if (anchor.classList.contains(nameCls)) return;
    ensureStyleAndTooltip(doc);
    anchor.classList.add(nameCls);
    anchor.setAttribute('data-ouwave-supporter', isDev ? 'dev' : '1');
    this.bindTooltip(doc, anchor, isDev, false);
  }

  private scanDoc(doc: Document): void {
    ensureStyleAndTooltip(doc);
    const anchors = doc.querySelectorAll<HTMLAnchorElement>('a[href]');
    for (const a of anchors) {
      if (!this.isUsernameAnchor(a)) continue;
      const slug = extractSupporterSlug(a.getAttribute('href'));
      if (!slug) {
        a.dataset.ouwaveSupporterChecked = '1';
        continue;
      }
      a.dataset.ouwaveSupporterChecked = '1';
      this.attachBadge(doc, a, slug);
    }

    // Also badge profile page H1/username heading when viewing /neketke or /animej-top directly
    const pathParts = (doc === document ? location.pathname : doc.location?.pathname ?? '')
      .replace(/^\/n(?=\/)/, '')
      .split('/')
      .filter(Boolean);
    if (pathParts.length === 1 && OUWAVE_SUPPORTERS.has(pathParts[0].toLowerCase())) {
      const profileSlug = pathParts[0].toLowerCase();
      const isDev = OUWAVE_DEVELOPERS.has(profileSlug);
      const h = doc.querySelector<HTMLElement>(
        '.profileHeaderInfo__userName, main h1, #content h1',
      );
      if (
        h &&
        !h.querySelector('.ouwave-supporter-badge') &&
        !h.nextElementSibling?.classList.contains('ouwave-supporter-badge')
      ) {
        h.appendChild(this.createBadge(doc, true, isDev));
      }
    }

    this.patchVerificationSection(doc);
  }

  private patchVerificationSection(doc: Document): void {
    const TG_URL = 'https://t.me/oulan1';
    const labelRe = /^(Значок верификации|Verification badge)$/i;
    const btnRe = /^(Запросить верификацию|Request verification)$/i;

    // 1. Replace SoundCloud's blue checkmark next to "Значок верификации" with our purple ouWave badge
    const candidates = doc.querySelectorAll<HTMLElement>('h1, h2, h3, h4, label, span, div, p');
    for (const el of candidates) {
      if (el.closest('#ouwave-wave-host, #ouwave-eq-host, #ouwave-karaoke-host')) continue;
      if (el.dataset.owVerifyPatched === '1') continue;
      const txt = el.textContent?.trim() ?? '';
      if (!txt || txt.length > 36 || !labelRe.test(txt)) continue;
      // Prefer the innermost element holding that text
      if (
        el.children.length > 0 &&
        Array.from(el.children).some((c) => labelRe.test(c.textContent?.trim() ?? ''))
      ) {
        continue;
      }

      el.dataset.owVerifyPatched = '1';
      const container = el.parentElement ?? el;
      const blueIcon = container.querySelector<HTMLElement>(
        'svg:not(.ouwave-supporter-badge svg), img:not(.ouwave-supporter-badge img), i, [class*="verified" i], [class*="badge" i]',
      );

      if (blueIcon && !blueIcon.closest('.ouwave-supporter-badge') && !blueIcon.dataset.owReplacedBadge) {
        blueIcon.dataset.owReplacedBadge = '1';
        blueIcon.style.setProperty('display', 'none', 'important');
        if (!blueIcon.nextElementSibling?.classList.contains('ouwave-supporter-badge')) {
          blueIcon.after(this.createBadge(doc, true, false));
        }
      } else if (
        !el.querySelector('.ouwave-supporter-badge') &&
        !el.nextElementSibling?.classList.contains('ouwave-supporter-badge')
      ) {
        el.after(this.createBadge(doc, true, false));
      }
    }

    // 2. Redirect "Запросить верификацию" button/link to Telegram @oulan1
    const buttons = doc.querySelectorAll<HTMLElement>('button, a, [role="button"]');
    for (const btn of buttons) {
      if (btn.closest('#ouwave-wave-host, #ouwave-eq-host, #ouwave-karaoke-host')) continue;
      if (btn.dataset.owTgBound === '1') continue;
      const txt = btn.textContent?.trim() ?? '';
      if (!txt || txt.length > 36 || !btnRe.test(txt)) continue;

      btn.dataset.owTgBound = '1';
      btn.setAttribute('title', 'Открыть Telegram @oulan1');
      if (btn.tagName === 'A') {
        const a = btn as HTMLAnchorElement;
        a.href = TG_URL;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      btn.addEventListener(
        'click',
        (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          window.open(TG_URL, '_blank', 'noopener,noreferrer');
        },
        true,
      );
    }
  }

  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.scanTimer !== null) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
  }
}
