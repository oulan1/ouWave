import {
  DEFAULT_BADGE_REGISTRY,
  renderBadgeSvg,
  sanitizeBadgeRegistry,
} from '../shared/badges-registry';
import type { RemoteBadgeEntry } from '../shared/types';

/**
 * Fallback defaults kept exported for tests/diagnostics; live registry loads from GitHub badges.json.
 */
export const OUWAVE_DEVELOPERS = new Set<string>(['neketke']);
export const OUWAVE_SUPPORTERS = new Set<string>(['neketke', 'animej-top']);

const BADGE_STYLE_ID = 'ouwave-supporter-style';
const TOOLTIP_ID = 'ouwave-supporter-tooltip';
let badgeGradSeq = 0;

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
  .ouwave-supporter-badge--dev,
  .ouwave-supporter-badge--square {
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
    transform: scale(1.14) rotate(var(--ow-badge-hover-rot, 0deg));
    filter: drop-shadow(0 0 8px var(--ow-badge-glow, rgba(168, 85, 247, 0.8)));
  }
  a.ouwave-badge-name,
  a.ouwave-badge-name:link,
  a.ouwave-badge-name:visited,
  a.ouwave-badge-name:active,
  .ouwave-badge-name {
    color: var(--ow-name-c, #c084fc) !important;
    text-shadow: 0 0 8px var(--ow-name-glow, rgba(168, 85, 247, 0.3));
    transition: color 0.14s ease, text-shadow 0.14s ease;
  }
  a.ouwave-badge-name:hover,
  .ouwave-badge-name:hover {
    color: var(--ow-name-h, #d8b4fe) !important;
    text-shadow: 0 0 10px var(--ow-name-glow, rgba(192, 132, 252, 0.55));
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
`;

function extractSupporterSlug(
  href: string | null,
  registry: Record<string, RemoteBadgeEntry>,
): string | null {
  if (!href) return null;
  try {
    const parsed = new URL(href, location.origin);
    if (!parsed.hostname.includes('soundcloud.com')) return null;
    const path = parsed.pathname.replace(/^\/n(?=\/)/, '').replace(/\/+$/, '');
    const parts = path.split('/').filter(Boolean);
    if (parts.length !== 1) return null;
    const slug = parts[0].toLowerCase();
    return Object.prototype.hasOwnProperty.call(registry, slug) ? slug : null;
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
    tip.textContent = DEFAULT_BADGE_REGISTRY['animej-top'].tooltip;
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
  private registry: Record<string, RemoteBadgeEntry> = { ...DEFAULT_BADGE_REGISTRY };

  start(): void {
    this.scanAll();
    this.observeDoc(document);
    void this.loadRemoteRegistry();
    window.setInterval(() => {
      const webi = getWebiDoc();
      if (webi) {
        this.observeDoc(webi);
        this.scanDoc(webi);
      }
    }, 1000);
  }

  private async loadRemoteRegistry(): Promise<void> {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'GET_REMOTE_BADGES' });
      if (!res || typeof res !== 'object') return;
      this.registry = sanitizeBadgeRegistry(res);
      // Re-scan existing anchors so newly added GitHub badges apply immediately
      const resetDoc = (doc: Document) => {
        doc
          .querySelectorAll<HTMLElement>('[data-ouwave-supporter-checked="1"]')
          .forEach((el) => delete el.dataset.ouwaveSupporterChecked);
      };
      resetDoc(document);
      const webi = getWebiDoc();
      if (webi) resetDoc(webi);
      this.scanAll();
    } catch {
      // Keep default fallback registry silently
    }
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

  private bindTooltip(
    doc: Document,
    el: HTMLElement,
    entry: RemoteBadgeEntry,
    hideOnClick = false,
  ): void {
    const showTip = () => {
      if (!el.isConnected) return;
      const tip = ensureStyleAndTooltip(doc);
      tip.textContent = entry.tooltip;
      tip.style.background = entry.tooltipBg;
      tip.style.borderColor = entry.tooltipBorder;
      tip.style.color = entry.tooltipText;
      tip.style.boxShadow = `0 8px 24px rgba(0, 0, 0, 0.55), 0 0 12px ${entry.tooltipBorder}`;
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

  private createBadge(doc: Document, isLarge: boolean, entry: RemoteBadgeEntry): HTMLSpanElement {
    ensureStyleAndTooltip(doc);
    const isSquare = entry.icon !== 'cloud';
    const badge = doc.createElement('span');
    badge.className = isSquare
      ? 'ouwave-supporter-badge ouwave-supporter-badge--square'
      : isLarge
        ? 'ouwave-supporter-badge ouwave-supporter-badge--large'
        : 'ouwave-supporter-badge';
    badge.style.setProperty('--ow-badge-glow', entry.badgeColor[1]);
    badge.style.setProperty('--ow-badge-hover-rot', entry.icon === 'hammer' ? '-8deg' : '0deg');
    badge.setAttribute('role', 'img');
    badge.setAttribute('aria-label', entry.tooltip);
    badge.innerHTML = renderBadgeSvg(entry, `ow-bg-grad-${++badgeGradSeq}`);
    this.bindTooltip(doc, badge, entry, true);
    return badge;
  }

  private attachBadge(doc: Document, anchor: HTMLAnchorElement, slug: string): void {
    const entry = this.registry[slug];
    if (!entry) return;
    const insideProfileHeading = Boolean(anchor.closest('.profileHeaderInfo__userName, h1'));
    if (insideProfileHeading) {
      // Badge icon ONLY on the user's profile heading
      if (anchor.nextElementSibling?.classList.contains('ouwave-supporter-badge')) return;
      if (anchor.querySelector('.ouwave-supporter-badge')) return;
      anchor.after(this.createBadge(doc, true, entry));
      return;
    }

    // Everywhere else (tracks, playlists, feed, cards, comments): colored nickname ONLY!
    anchor.classList.add('ouwave-badge-name');
    anchor.style.setProperty('--ow-name-c', entry.nameColor);
    anchor.style.setProperty('--ow-name-h', entry.nameHoverColor);
    anchor.style.setProperty('--ow-name-glow', entry.tooltipBorder);
    if (anchor.dataset.ouwaveBadgeBound === '1') return;
    anchor.dataset.ouwaveBadgeBound = '1';
    anchor.setAttribute('data-ouwave-supporter', slug);
    this.bindTooltip(doc, anchor, entry, false);
  }

  private scanDoc(doc: Document): void {
    ensureStyleAndTooltip(doc);
    const anchors = doc.querySelectorAll<HTMLAnchorElement>('a[href]');
    for (const a of anchors) {
      if (!this.isUsernameAnchor(a)) continue;
      const slug = extractSupporterSlug(a.getAttribute('href'), this.registry);
      if (!slug) {
        a.dataset.ouwaveSupporterChecked = '1';
        continue;
      }
      a.dataset.ouwaveSupporterChecked = '1';
      this.attachBadge(doc, a, slug);
    }

    // Also badge profile page H1/username heading when viewing a badged user directly
    const pathParts = (doc === document ? location.pathname : doc.location?.pathname ?? '')
      .replace(/^\/n(?=\/)/, '')
      .split('/')
      .filter(Boolean);
    if (pathParts.length === 1) {
      const profileSlug = pathParts[0].toLowerCase();
      const entry = this.registry[profileSlug];
      if (entry) {
        const h = doc.querySelector<HTMLElement>(
          '.profileHeaderInfo__userName, main h1, #content h1',
        );
        if (
          h &&
          !h.querySelector('.ouwave-supporter-badge') &&
          !h.nextElementSibling?.classList.contains('ouwave-supporter-badge')
        ) {
          h.appendChild(this.createBadge(doc, true, entry));
        }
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
          blueIcon.after(
            this.createBadge(doc, true, this.registry['animej-top'] ?? DEFAULT_BADGE_REGISTRY['animej-top']),
          );
        }
      } else if (
        !el.querySelector('.ouwave-supporter-badge') &&
        !el.nextElementSibling?.classList.contains('ouwave-supporter-badge')
      ) {
        el.after(
          this.createBadge(doc, true, this.registry['animej-top'] ?? DEFAULT_BADGE_REGISTRY['animej-top']),
        );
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
