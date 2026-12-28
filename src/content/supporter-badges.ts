/**
 * Verified ouWave supporters (SoundCloud profile slugs, lowercase).
 */
export const OUWAVE_SUPPORTERS = new Set<string>(['neketke', 'animej-top']);

const BADGE_STYLE_ID = 'ouwave-supporter-style';
const TOOLTIP_ID = 'ouwave-supporter-tooltip';

const PURPLE_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="16" height="16" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="ow-sup-grad" x1="8" y1="30" x2="120" y2="96" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#A855F7" />
      <stop offset="55%" stop-color="#8B5CF6" />
      <stop offset="100%" stop-color="#6D28D9" />
    </linearGradient>
  </defs>
  <g fill="url(#ow-sup-grad)">
    <rect x="6" y="70" width="5.5" height="19" rx="2.75" />
    <rect x="16" y="57" width="6" height="32" rx="3" />
    <rect x="26.5" y="61" width="6" height="28" rx="3" />
    <rect x="37" y="45" width="6" height="44" rx="3" />
    <rect x="47.5" y="42" width="6" height="47" rx="3" />
    <path d="M60.5 39.2C63.8 36.2 69.2 34 75.5 34C88.2 34 98.7 43.3 100.7 55.5C102.5 54.9 104.5 54.6 106.5 54.6C115.6 54.6 123 62.1 123 71.8C123 81.3 115.5 89 106 89H62C59.8 89 58 87.2 58 85V43.8C58 42.1 58.9 40.5 60.5 39.2Z" />
  </g>
</svg>`;

const BADGE_CSS = `
  .ouwave-supporter-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 17px;
    height: 17px;
    margin-left: 5px;
    vertical-align: middle;
    cursor: help;
    flex-shrink: 0;
    transition: transform 0.14s ease, filter 0.14s ease;
  }
  .ouwave-supporter-badge:hover {
    transform: scale(1.18);
    filter: drop-shadow(0 0 6px rgba(168, 85, 247, 0.75));
  }
  #${TOOLTIP_ID} {
    position: fixed;
    z-index: 2147483647;
    pointer-events: none;
    padding: 6px 10px;
    border-radius: 7px;
    background: #171222;
    border: 1px solid rgba(168, 85, 247, 0.65);
    color: #f3e8ff;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 12px;
    font-weight: 600;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5), 0 0 12px rgba(139, 92, 246, 0.25);
    white-space: nowrap;
    opacity: 0;
    transform: translateY(3px);
    transition: opacity 0.12s ease, transform 0.12s ease;
  }
  #${TOOLTIP_ID}.visible {
    opacity: 1;
    transform: translateY(0);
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
    tip.textContent = 'Этот пользователь поддержал создание ouWave';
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
  }

  scanAll(): void {
    this.scanDoc(document);
    const webi = getWebiDoc();
    if (webi) this.scanDoc(webi);
  }

  private isUsernameAnchor(a: HTMLAnchorElement): boolean {
    if (a.closest('#ouwave-wave-host, #ouwave-eq-host, #ouwave-karaoke-host')) return false;
    if (a.dataset.ouwaveSupporterChecked === '1') return false;
    // Skip avatar-only links, nav tabs, and huge cards wrapping multiple lines
    const text = a.textContent?.trim() ?? '';
    if (!text || text.length > 48) return false;
    if (a.closest('nav.header__navWrapper, .header__navMenu, .header__logo, .profileTabs, .g-tabs')) {
      return false;
    }
    if (a.querySelector('img, picture, canvas') && !a.querySelector('span')) return false;
    return true;
  }

  private attachBadge(doc: Document, anchor: HTMLAnchorElement): void {
    // Prevent duplicate badge right after this anchor
    if (anchor.nextElementSibling?.classList.contains('ouwave-supporter-badge')) return;
    if (anchor.querySelector('.ouwave-supporter-badge')) return;

    const tip = ensureStyleAndTooltip(doc);
    const badge = doc.createElement('span');
    badge.className = 'ouwave-supporter-badge';
    badge.setAttribute('aria-label', 'Этот пользователь поддержал создание ouWave');
    badge.innerHTML = PURPLE_LOGO_SVG;

    const showTip = () => {
      const r = badge.getBoundingClientRect();
      tip.classList.add('visible');
      const tipW = tip.offsetWidth || 260;
      const tipH = tip.offsetHeight || 30;
      const winW = (doc.defaultView ?? window).innerWidth;
      const left = Math.max(8, Math.min(winW - tipW - 8, r.left + r.width / 2 - tipW / 2));
      const top = r.top >= tipH + 10 ? r.top - tipH - 8 : r.bottom + 8;
      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = `${Math.round(top)}px`;
    };
    const hideTip = () => {
      tip.classList.remove('visible');
    };

    badge.addEventListener('mouseenter', showTip);
    badge.addEventListener('mouseleave', hideTip);
    badge.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
    });

    anchor.after(badge);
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
      this.attachBadge(doc, a);
    }

    // Also badge profile page H1/username heading when viewing /neketke or /animej-top directly
    const pathParts = (doc === document ? location.pathname : doc.location?.pathname ?? '')
      .replace(/^\/n(?=\/)/, '')
      .split('/')
      .filter(Boolean);
    if (pathParts.length === 1 && OUWAVE_SUPPORTERS.has(pathParts[0].toLowerCase())) {
      const h = doc.querySelector<HTMLElement>(
        '.profileHeaderInfo__userName, main h1, #content h1',
      );
      if (h && !h.querySelector('.ouwave-supporter-badge') && !h.nextElementSibling?.classList.contains('ouwave-supporter-badge')) {
        const fakeA = h;
        const tip = ensureStyleAndTooltip(doc);
        const badge = doc.createElement('span');
        badge.className = 'ouwave-supporter-badge';
        badge.setAttribute('aria-label', 'Этот пользователь поддержал создание ouWave');
        badge.innerHTML = PURPLE_LOGO_SVG;
        badge.addEventListener('mouseenter', () => {
          const r = badge.getBoundingClientRect();
          tip.classList.add('visible');
          const tipW = tip.offsetWidth || 260;
          const tipH = tip.offsetHeight || 30;
          const winW = (doc.defaultView ?? window).innerWidth;
          tip.style.left = `${Math.round(Math.max(8, Math.min(winW - tipW - 8, r.left + r.width / 2 - tipW / 2)))}px`;
          tip.style.top = `${Math.round(r.top >= tipH + 10 ? r.top - tipH - 8 : r.bottom + 8)}px`;
        });
        badge.addEventListener('mouseleave', () => tip.classList.remove('visible'));
        fakeA.appendChild(badge);
      }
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
