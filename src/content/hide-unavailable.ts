const STYLE_ID = 'ouwave-hide-unavailable-style';
const HIDE_CSS = `
  [data-ow-unavailable='1'] {
    display: none !important;
  }
`;

const ROW_SELECTOR =
  '.trackList__item, .systemPlaylistTrackList__item, .trackItem';

const UNAVAILABLE_TEXT_RE =
  /^(Not available in .+|Недоступно в .+|This track is not available.*|Этот трек недоступен.*)$/i;

const UGC_SKIP_SELECTOR =
  '.trackItem__trackTitle, .trackItem__username, .soundTitle__title, .soundTitle__username, .commentItem__body';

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

export function isUnavailableTrackRow(row: Element): boolean {
  if (
    row.classList.contains('m-disabled') ||
    row.classList.contains('disabled') ||
    row.classList.contains('m-unavailable') ||
    row.classList.contains('is-unavailable') ||
    row.classList.contains('geoBlocked') ||
    row.querySelector('.geoBlocked, .trackItem__geoBlock, [class*="geoBlock" i], [class*="notAvailable" i]')
  ) {
    return true;
  }

  const leaves = row.querySelectorAll('span, div, p, small');
  for (const el of leaves) {
    if (el.children.length > 0) continue;
    if (el.closest(UGC_SKIP_SELECTOR)) continue;
    const txt = el.textContent?.trim();
    if (!txt || txt.length > 96) continue;
    if (UNAVAILABLE_TEXT_RE.test(txt)) return true;
  }
  return false;
}

/**
 * Optionally hides grey regionally/license-unavailable tracks inside SoundCloud playlists.
 * Off by default; reversible instantly without page reload.
 */
export class UnavailableTracksHider {
  private enabled = false;
  private observedDocs = new WeakSet<Document>();
  private observers: MutationObserver[] = [];
  private scanTimer: number | null = null;
  private iframeTimer: number | null = null;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      this.applyToDoc(document);
      const webi = getWebiDoc();
      if (webi) this.applyToDoc(webi);
      if (this.iframeTimer === null) {
        this.iframeTimer = window.setInterval(() => {
          if (!this.enabled) return;
          const doc = getWebiDoc();
          if (doc) this.applyToDoc(doc);
        }, 1200);
      }
    } else {
      this.clearDoc(document);
      const webi = getWebiDoc();
      if (webi) this.clearDoc(webi);
      for (const mo of this.observers) mo.disconnect();
      this.observers = [];
      this.observedDocs = new WeakSet<Document>();
      if (this.scanTimer !== null) {
        clearTimeout(this.scanTimer);
        this.scanTimer = null;
      }
      if (this.iframeTimer !== null) {
        clearInterval(this.iframeTimer);
        this.iframeTimer = null;
      }
    }
  }

  private applyToDoc(doc: Document): void {
    if (!doc.getElementById(STYLE_ID)) {
      const style = doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = HIDE_CSS;
      (doc.head || doc.documentElement).appendChild(style);
    }
    this.scanDoc(doc);
    if (!this.observedDocs.has(doc) && doc.body) {
      this.observedDocs.add(doc);
      const mo = new MutationObserver(() => {
        if (!this.enabled || this.scanTimer !== null) return;
        this.scanTimer = window.setTimeout(() => {
          this.scanTimer = null;
          if (!this.enabled) return;
          this.scanDoc(document);
          const w = getWebiDoc();
          if (w) this.scanDoc(w);
        }, 250);
      });
      mo.observe(doc.body, { childList: true, subtree: true, characterData: true });
      this.observers.push(mo);
    }
  }

  private scanDoc(doc: Document): void {
    const rows = doc.querySelectorAll(ROW_SELECTOR);
    for (const row of rows) {
      if (row.closest('#ouwave-wave-host, #ouwave-eq-host, #ouwave-karaoke-host')) continue;
      if (isUnavailableTrackRow(row)) {
        const target = row.closest('.trackList__item, .systemPlaylistTrackList__item') ?? row;
        if (target.getAttribute('data-ow-unavailable') !== '1') {
          target.setAttribute('data-ow-unavailable', '1');
        }
      }
    }
  }

  private clearDoc(doc: Document): void {
    doc.getElementById(STYLE_ID)?.remove();
    doc
      .querySelectorAll('[data-ow-unavailable="1"]')
      .forEach((el) => el.removeAttribute('data-ow-unavailable'));
  }
}
