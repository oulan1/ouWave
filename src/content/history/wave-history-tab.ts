import {
  captureArtworkToCache,
  getMemoryCachedArtwork,
  hydrateArtworkCache,
  subscribeArtworkCached,
} from '../../shared/artwork-cache';
import { findExternalArtwork } from '../../shared/artwork-fallback';
import { getAllCachedArtworks } from '../../shared/db';
import type {
  CachedArtworkRecord,
  ScTrack,
  SessionHistoryItem,
  SmartMixId,
  SmartMixRecord,
} from '../../shared/types';
import { SMART_MIX_META } from '../../shared/smart-mixes';
import type { SiteTheme } from '../theme';

type LibraryTabId = 'history' | SmartMixId;

const TAB_DEFS: { id: LibraryTabId; domId: string; label: string; href: string }[] = [
  { id: 'history', domId: 'ouwave-history-tab', label: 'История волны', href: '#ouwave-history' },
  { id: 'daily', domId: 'ouwave-mix-daily-tab', label: 'Микс дня', href: '#ouwave-daily' },
  { id: 'forgotten', domId: 'ouwave-mix-forgotten-tab', label: 'Забытые лайки', href: '#ouwave-forgotten' },
  { id: 'discovery', domId: 'ouwave-mix-discovery-tab', label: 'Открытия', href: '#ouwave-discovery' },
];

const PANEL_HOST_ID = 'ouwave-history-panel-host';
const STYLE_ID = 'ouwave-history-tab-style';

const TAB_LINK_CSS = `
  .ouwave-lib-tab .ouwave-tab-link {
    cursor: pointer;
    position: relative;
  }
  .ouwave-lib-tab.active .ouwave-tab-link,
  .ouwave-lib-tab .ouwave-tab-link.active {
    color: var(--ow-accent, #ff5500) !important;
    border-bottom: 2px solid var(--ow-accent, #ff5500) !important;
  }
  .ouwave-lib-tab.active .ouwave-tab-link::after {
    display: none;
  }
`;

const PANEL_CSS = `
  :host {
    display: block;
    width: 100%;
    max-width: 1240px;
    margin: 0 auto;
    padding: 18px 0 36px;
    box-sizing: border-box;
    font-family: var(--ow-font, 'Soehne', 'SoundCloud Sans', 'Inter', system-ui, sans-serif);
    color: #f2f2f2;
  }
  .wh-wrap[data-theme="light"] {
    color: #121212;
  }
  .wh-wrap[data-oled="1"] {
    background: #000000;
  }
  .wh-wrap[data-oled="1"] .wh-row:hover {
    background: #0d0d0d;
  }
  .wh-wrap[data-oled="1"] .wh-art-wrap {
    background: #0a0a0a;
  }
  .wh-wrap[data-lg="1"] {
    padding: 18px 20px;
    border-radius: 12px;
    background: var(--ow-lg-card-bg, rgba(18, 18, 22, 0.3));
    border: 1px solid var(--ow-lg-border, rgba(255, 255, 255, 0.24));
    backdrop-filter: var(--ow-lg-backdrop, blur(14px) saturate(1.35));
    -webkit-backdrop-filter: var(--ow-lg-backdrop, blur(14px) saturate(1.35));
    box-shadow: var(--ow-lg-shadow, inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 12px 34px rgba(0, 0, 0, 0.32));
  }
  .wh-wrap[data-lg="1"] .wh-row:hover {
    background: rgba(255, 255, 255, 0.08);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
  }
  .wh-wrap[data-lg="1"] .wh-btn:not(.primary) {
    background: var(--ow-lg-btn-bg, linear-gradient(180deg, rgba(255,255,255,0.2), rgba(255,255,255,0.06)));
    border-color: var(--ow-lg-border, rgba(255, 255, 255, 0.26));
    border-radius: 9999px;
    box-shadow: var(--ow-lg-btn-shadow);
    backdrop-filter: var(--ow-lg-btn-backdrop, blur(10px) saturate(1.3));
    -webkit-backdrop-filter: var(--ow-lg-btn-backdrop, blur(10px) saturate(1.3));
    transition: transform 0.14s ease, box-shadow 0.16s ease, filter 0.14s ease;
  }
  .wh-wrap[data-lg="1"] .wh-btn:not(.primary):hover {
    box-shadow: var(--ow-lg-btn-shadow-hover);
    filter: brightness(1.12);
    transform: translateY(-1px);
  }
  .wh-wrap[data-lg="1"] .wh-btn.primary,
  .wh-wrap[data-lg="1"] .wh-play {
    background: var(--ow-lg-btn-bg-orange, #ff5500);
    border: 1px solid rgba(255, 220, 195, 0.56);
    border-radius: 9999px;
    box-shadow: inset 0 1.2px 0 rgba(255, 238, 225, 0.68), inset 0 -2px 5px rgba(120, 28, 0, 0.34), 0 5px 15px rgba(255, 85, 0, 0.36);
  }
  .wh-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;
    padding-bottom: 12px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  }
  .wh-wrap[data-theme="light"] .wh-header {
    border-bottom-color: rgba(0, 0, 0, 0.1);
  }
  .wh-title {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .wh-sub {
    font-size: 12px;
    color: #999;
    margin-top: 2px;
  }
  .wh-wrap[data-theme="light"] .wh-sub {
    color: #666;
  }
  .wh-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .wh-btn {
    border: 1px solid rgba(255, 255, 255, 0.18);
    background: transparent;
    color: inherit;
    border-radius: 4px;
    padding: 6px 12px;
    font-size: 12px;
    font-weight: 500;
    font-family: inherit;
    cursor: pointer;
    transition: border-color 0.14s ease, color 0.14s ease, background 0.14s ease;
  }
  .wh-wrap[data-theme="light"] .wh-btn {
    border-color: rgba(0, 0, 0, 0.18);
  }
  .wh-btn:hover {
    border-color: var(--ow-accent, #ff5500);
    color: var(--ow-accent, #ff5500);
  }
  .wh-btn.primary {
    background: var(--ow-accent, #ff5500);
    border-color: var(--ow-accent, #ff5500);
    color: #ffffff;
  }
  .wh-btn.primary:hover {
    filter: brightness(1.08);
    color: #ffffff;
  }
  .wh-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .wh-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 9px 10px;
    border-radius: 6px;
    transition: background 0.12s ease;
  }
  .wh-row:hover {
    background: rgba(255, 255, 255, 0.055);
  }
  .wh-wrap[data-theme="light"] .wh-row:hover {
    background: rgba(0, 0, 0, 0.04);
  }
  .wh-play {
    width: 34px;
    height: 34px;
    border-radius: 9999px;
    border: none;
    background: var(--ow-accent, #ff5500);
    color: #fff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: transform 0.12s ease, filter 0.12s ease;
  }
  .wh-play:hover {
    filter: brightness(1.08);
    transform: scale(1.05);
  }
  .wh-art-wrap {
    width: 48px;
    height: 48px;
    border-radius: 4px;
    flex-shrink: 0;
    position: relative;
    overflow: hidden;
    background: #24242a;
    border: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ow-accent, #ff5500);
  }
  .wh-wrap[data-theme="light"] .wh-art-wrap {
    background: #f0f0f0;
    border-color: rgba(0, 0, 0, 0.08);
  }
  .wh-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .wh-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .wh-artist,
  .wh-artist:link,
  .wh-artist:visited,
  .wh-artist:focus,
  .wh-artist:active {
    font-size: 12px;
    color: #999;
    text-decoration: none;
    outline: none;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    width: fit-content;
    max-width: 100%;
  }
  .wh-wrap[data-theme="light"] .wh-artist,
  .wh-wrap[data-theme="light"] .wh-artist:link,
  .wh-wrap[data-theme="light"] .wh-artist:visited {
    color: #666;
  }
  .wh-artist:hover {
    color: #ff5500;
  }
  .wh-track,
  .wh-track:link,
  .wh-track:visited,
  .wh-track:focus,
  .wh-track:active {
    font-size: 14px;
    font-weight: 500;
    color: inherit;
    text-decoration: none;
    outline: none;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    width: fit-content;
    max-width: 100%;
  }
  .wh-track:hover {
    color: #ff5500;
  }
  .wh-right {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-shrink: 0;
    font-size: 12px;
    color: #999;
  }
  .wh-genre {
    padding: 2px 8px;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.07);
    color: #ccc;
    font-size: 11px;
  }
  .wh-wrap[data-theme="light"] .wh-genre {
    background: rgba(0, 0, 0, 0.06);
    color: #444;
  }
  .wh-empty {
    padding: 36px 16px;
    text-align: center;
    color: #888;
    font-size: 13.5px;
  }
`;

function fmtTime(ms: number): string {
  const sec = Math.max(0, Math.floor((ms || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtRelRu(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'только что';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min} мин назад`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} ч назад`;
  const days = Math.floor(hrs / 24);
  return `${days} дн назад`;
}

function isLibraryRoute(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '').toLowerCase();
  return clean === '/you' || clean.startsWith('/you/');
}

function spaNavigate(url: string): void {
  try {
    const parsed = new URL(url, location.origin);
    if (parsed.origin !== location.origin) return;
    history.pushState({}, '', parsed.pathname + parsed.search + parsed.hash);
    window.dispatchEvent(new PopStateEvent('popstate'));
  } catch {
    location.href = url;
  }
}

export interface WaveHistoryTabHandlers {
  onPlayItem: (item: SessionHistoryItem) => void;
  onClearHistory: () => void;
  onLoadMix: (id: SmartMixId, force: boolean) => Promise<SmartMixRecord>;
  onPlayMixTracks: (tracks: ScTrack[], startIndex: number) => void;
}

/**
 * Adds native-styled "История волны", "Микс дня", "Забытые лайки", and "Открытия" tabs
 * right next to "История" inside SoundCloud's Медиатека (/you/*) tab bar.
 */
export class WaveHistoryTab {
  private activeTab: LibraryTabId | null = null;
  private mixData: Partial<Record<SmartMixId, SmartMixRecord>> = {};
  private mixLoading = new Set<SmartMixId>();
  private host: HTMLDivElement | null = null;
  private wrap: HTMLDivElement | null = null;
  private hiddenSiblings: HTMLElement[] = [];
  private imgObserver: IntersectionObserver | null = null;
  private imgQueue: {
    img: HTMLImageElement;
    trackId: number;
    url: string;
    attempt: number;
    title: string;
    artist: string;
    extTried: boolean;
  }[] = [];
  private imgInFlight = 0;
  private lastRenderKey = '';
  private cacheHydrated = false;
  private latestItems: SessionHistoryItem[] = [];
  private latestTheme: SiteTheme = 'dark';
  private latestFont = '';
  private latestOled = false;
  private latestLg = false;
  private handlers: WaveHistoryTabHandlers;

  constructor(handlers: WaveHistoryTabHandlers) {
    this.handlers = handlers;
    subscribeArtworkCached((rec) => this.applyCachedArtworkToDom(rec));
  }

  private applyCachedArtworkToDom(rec: CachedArtworkRecord): void {
    if (!this.wrap) return;
    const imgs = this.wrap.querySelectorAll<HTMLImageElement>(
      `img.wh-art[data-ow-track-id="${rec.trackId}"]`,
    );
    for (const img of imgs) {
      if (rec.dataUrl && !img.src.startsWith('data:')) {
        this.imgObserver?.unobserve(img);
        img.dataset.owCached = '1';
        img.src = rec.dataUrl;
        img.style.display = 'block';
      } else if (
        rec.resolvedUrl &&
        img.dataset.owCached !== '1' &&
        img.dataset.owExtTried !== '1' &&
        img.style.display === 'none'
      ) {
        img.dataset.owSrc = rec.resolvedUrl;
        img.dataset.owExtTried = '1';
        this.imgQueue.push({
          img,
          trackId: rec.trackId,
          url: rec.resolvedUrl,
          attempt: 0,
          title: img.dataset.owTitle ?? '',
          artist: img.dataset.owArtist ?? '',
          extTried: true,
        });
        this.pumpImageQueue();
      }
    }
  }

  private ensureCacheHydrated(): void {
    if (this.cacheHydrated) return;
    this.cacheHydrated = true;
    void getAllCachedArtworks()
      .then((map) => {
        hydrateArtworkCache(map);
        for (const rec of map.values()) {
          this.applyCachedArtworkToDom(rec);
        }
      })
      .catch(() => {
        this.cacheHydrated = false;
      });
  }

  private pumpImageQueue(): void {
    // Cap parallel sndcdn.com TLS connections to 3 so bursts aren't dropped
    while (this.imgInFlight < 3 && this.imgQueue.length > 0) {
      const task = this.imgQueue.shift()!;
      if (!task.img.isConnected || task.img.dataset.owCached === '1') continue;
      this.imgInFlight += 1;
      const finish = () => {
        this.imgInFlight = Math.max(0, this.imgInFlight - 1);
        this.pumpImageQueue();
      };
      task.img.onload = () => {
        if (task.img.dataset.owCached === '1') {
          finish();
          return;
        }
        task.img.style.display = 'block';
        const loadedUrl = task.img.currentSrc || task.url;
        if (loadedUrl && !loadedUrl.startsWith('data:')) {
          void captureArtworkToCache(task.trackId, task.img, loadedUrl);
        }
        finish();
      };
      task.img.onerror = () => {
        if (task.img.dataset.owCached === '1') {
          finish();
          return;
        }
        task.img.style.display = 'none';
        finish();
        if (!task.extTried && task.attempt >= 1) {
          // Immediately try Apple Music / Deezer cover fallback on failed SC artwork
          void findExternalArtwork(task.title, task.artist).then((ext) => {
            if (ext && task.img.isConnected && task.img.dataset.owCached !== '1') {
              this.imgQueue.push({
                ...task,
                url: ext,
                attempt: 0,
                extTried: true,
              });
              this.pumpImageQueue();
            }
          });
          return;
        }
        if (task.attempt < 1 && !task.extTried && task.img.isConnected) {
          window.setTimeout(() => {
            if (task.img.isConnected && task.img.dataset.owCached !== '1') {
              this.imgQueue.push({ ...task, attempt: task.attempt + 1 });
              this.pumpImageQueue();
            }
          }, 550);
        }
      };
      task.img.src = task.url;
    }
  }

  private ensureTabStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = TAB_LINK_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  private restoreHiddenContent(): void {
    this.lastRenderKey = '';
    this.imgObserver?.disconnect();
    this.imgObserver = null;
    this.imgQueue = [];
    this.imgInFlight = 0;
    for (const el of this.hiddenSiblings) {
      el.style.display = '';
    }
    this.hiddenSiblings = [];
    if (this.host?.isConnected) {
      this.host.remove();
    }
  }

  private ensureMixLoaded(id: SmartMixId, force = false): void {
    if (this.mixLoading.has(id)) return;
    if (!force && this.mixData[id] && this.mixData[id]!.tracks.length > 0) return;
    this.mixLoading.add(id);
    this.lastRenderKey = '';
    if (this.activeTab === id) {
      this.sync(this.latestItems, this.latestTheme, this.latestFont, this.latestOled, this.latestLg);
    }
    void this.handlers
      .onLoadMix(id, force)
      .then((rec) => {
        this.mixData[id] = rec;
      })
      .finally(() => {
        this.mixLoading.delete(id);
        this.lastRenderKey = '';
        if (this.activeTab === id) {
          this.sync(this.latestItems, this.latestTheme, this.latestFont, this.latestOled, this.latestLg);
        }
      });
  }

  invalidateMixes(): void {
    this.mixData = {};
    this.lastRenderKey = '';
  }

  sync(
    items: SessionHistoryItem[],
    theme: SiteTheme,
    fontFamily: string,
    oled = false,
    liquidGlass = false,
  ): void {
    this.latestItems = items;
    this.latestTheme = theme;
    this.latestFont = fontFamily;
    this.latestOled = oled;
    this.latestLg = liquidGlass;

    const onLibrary = isLibraryRoute(location.pathname);
    if (!onLibrary) {
      this.activeTab = null;
      this.restoreHiddenContent();
      return;
    }

    this.ensureTabStyle();
    const historyLink = document.querySelector<HTMLAnchorElement>(
      '.g-tabs a[href="/you/history"], .g-tabs a[href$="/history"]',
    );
    const tabList = historyLink?.closest('ul.g-tabs, .g-tabs');
    if (!historyLink || !tabList) return;

    const firstExisting = document.getElementById(TAB_DEFS[0].domId);
    if (!firstExisting) {
      let anchorNode: Element = historyLink.closest('li') ?? historyLink;
      for (const def of TAB_DEFS) {
        const li = document.createElement('li');
        li.id = def.domId;
        li.className = 'g-tabs-item ouwave-lib-tab';
        const link = document.createElement('a');
        link.className = 'g-tabs-link ouwave-tab-link';
        link.href = def.href;
        link.textContent = def.label;
        link.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          this.activeTab = def.id;
          this.lastRenderKey = '';
          if (def.id !== 'history') {
            this.ensureMixLoaded(def.id, false);
          }
          this.sync(this.latestItems, this.latestTheme, this.latestFont, this.latestOled, this.latestLg);
        });
        li.appendChild(link);
        anchorNode.after(li);
        anchorNode = li;
      }

      // Clicking any native SC tab closes our panel cleanly
      tabList.addEventListener(
        'click',
        (ev) => {
          const target = ev.target as HTMLElement | null;
          if (!target || target.closest('.ouwave-lib-tab')) return;
          if (target.closest('a.g-tabs-link')) {
            this.activeTab = null;
            this.restoreHiddenContent();
            this.setActiveClasses(tabList, null);
          }
        },
        true,
      );
    }

    this.setActiveClasses(tabList, this.activeTab);

    if (this.activeTab) {
      this.renderPanel(tabList, this.activeTab, items, theme, fontFamily, oled);
    } else {
      this.restoreHiddenContent();
    }
  }

  private setActiveClasses(tabList: Element, activeTab: LibraryTabId | null): void {
    for (const def of TAB_DEFS) {
      const li = document.getElementById(def.domId);
      const link = li?.querySelector('.ouwave-tab-link');
      const isAct = activeTab === def.id;
      if (li) li.classList.toggle('active', isAct);
      if (link) link.classList.toggle('active', isAct);
    }

    if (activeTab) {
      for (const a of tabList.querySelectorAll<HTMLElement>('a.g-tabs-link.active')) {
        if (!a.classList.contains('ouwave-tab-link')) {
          a.dataset.owWasActive = '1';
          a.classList.remove('active');
        }
      }
    } else {
      for (const a of tabList.querySelectorAll<HTMLElement>('a[data-ow-was-active="1"]')) {
        delete a.dataset.owWasActive;
        a.classList.add('active');
      }
    }
  }

  private renderPanel(
    tabList: Element,
    tabId: LibraryTabId,
    items: SessionHistoryItem[],
    theme: SiteTheme,
    fontFamily: string,
    oled: boolean,
  ): void {
    const tabsContainer = tabList.closest('.l-collection, .collection__header, .g-tabs')?.parentElement ?? document.querySelector('#content');
    if (!tabsContainer) return;

    // Hide sibling content panels (everything after the header containing the tab bar)
    const tabHeaderBlock = tabList.closest('.collection__header, .tabs, .g-tabs');
    if (tabHeaderBlock && this.hiddenSiblings.length === 0) {
      let cur = tabHeaderBlock.nextElementSibling as HTMLElement | null;
      while (cur) {
        if (cur.id !== PANEL_HOST_ID && cur.style.display !== 'none') {
          cur.style.display = 'none';
          this.hiddenSiblings.push(cur);
        }
        cur = cur.nextElementSibling as HTMLElement | null;
      }
    }

    if (!this.host) {
      const host = document.createElement('div');
      host.id = PANEL_HOST_ID;
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = PANEL_CSS;
      shadow.appendChild(style);
      const wrap = document.createElement('div');
      wrap.className = 'wh-wrap';
      shadow.appendChild(wrap);
      this.host = host;
      this.wrap = wrap;
    }

    this.host.style.setProperty('--ow-font', fontFamily);
    if (!this.host.isConnected) {
      if (tabHeaderBlock?.parentElement) {
        tabHeaderBlock.after(this.host);
      } else {
        tabsContainer.appendChild(this.host);
      }
    }

    if (!this.wrap) return;
    const oledFlag = oled && theme === 'dark' ? '1' : '';
    const isMix = tabId !== 'history';
    const mixRec = isMix ? this.mixData[tabId] : null;
    const mixBusy = isMix ? this.mixLoading.has(tabId) : false;
    const mixTracks = mixRec?.tracks ?? [];
    const displayRows: {
      trackId: number;
      title: string;
      artist: string;
      artworkUrl: string;
      permalinkUrl: string;
      artistUrl: string;
      duration: number;
      genre?: string;
      playedAt?: number;
      historyItem?: SessionHistoryItem;
      mixIndex?: number;
    }[] = isMix
      ? mixTracks.map((t, idx) => ({
          trackId: t.id,
          title: t.title,
          artist: t.user?.username ?? '',
          artworkUrl: t.artwork_url || t.user?.avatar_url || '',
          permalinkUrl: t.permalink_url,
          artistUrl: t.user?.permalink_url ?? '',
          duration: t.duration,
          genre: t.genre,
          mixIndex: idx,
        }))
      : items.map((it) => ({
          trackId: it.trackId,
          title: it.title,
          artist: it.artist,
          artworkUrl: it.artworkUrl,
          permalinkUrl: it.permalinkUrl,
          artistUrl: it.artistUrl,
          duration: it.duration,
          genre: it.genre,
          playedAt: it.playedAt,
          historyItem: it,
        }));

    const renderKey = isMix
      ? `${tabId}|${theme}|${oledFlag}|${this.latestLg ? 1 : 0}|${fontFamily}|${mixBusy ? 1 : 0}|${mixRec?.updatedAt ?? 0}|${mixTracks.length}|${mixTracks[0]?.id ?? 0}`
      : `history|${theme}|${oledFlag}|${this.latestLg ? 1 : 0}|${fontFamily}|${items.length}|${items[0]?.trackId ?? 0}|${items[0]?.playedAt ?? 0}|${items[items.length - 1]?.trackId ?? 0}`;

    if (this.lastRenderKey === renderKey && this.wrap.children.length > 0) {
      return;
    }
    this.lastRenderKey = renderKey;
    this.ensureCacheHydrated();

    this.wrap.setAttribute('data-theme', theme);
    if (oledFlag) this.wrap.setAttribute('data-oled', '1');
    else this.wrap.removeAttribute('data-oled');
    if (this.latestLg) this.wrap.setAttribute('data-lg', '1');
    else this.wrap.removeAttribute('data-lg');
    this.wrap.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'wh-header';
    const titleBox = document.createElement('div');
    const h2 = document.createElement('h2');
    h2.className = 'wh-title';
    const sub = document.createElement('div');
    sub.className = 'wh-sub';
    if (isMix) {
      const meta = SMART_MIX_META[tabId];
      h2.textContent = `${meta.title} (${mixTracks.length})`;
      sub.textContent = mixBusy ? 'Собираю подборку…' : meta.subtitle;
    } else {
      h2.textContent = `История Моей волны (${items.length})`;
      sub.textContent = 'Локальная история прослушиваний ouWave (до 200 треков)';
    }
    titleBox.appendChild(h2);
    titleBox.appendChild(sub);
    header.appendChild(titleBox);

    const actions = document.createElement('div');
    actions.className = 'wh-actions';
    if (isMix) {
      if (mixTracks.length > 0) {
        const playAllBtn = document.createElement('button');
        playAllBtn.type = 'button';
        playAllBtn.className = 'wh-btn primary';
        playAllBtn.textContent = 'Играть всё';
        playAllBtn.addEventListener('click', () => {
          this.handlers.onPlayMixTracks(mixTracks, 0);
        });
        actions.appendChild(playAllBtn);
      }
      const refreshBtn = document.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'wh-btn';
      refreshBtn.textContent = mixBusy ? 'Обновляю…' : 'Обновить';
      refreshBtn.disabled = mixBusy;
      refreshBtn.addEventListener('click', () => {
        this.ensureMixLoaded(tabId, true);
      });
      actions.appendChild(refreshBtn);
    } else if (items.length > 0) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'wh-btn';
      clearBtn.textContent = 'Очистить историю';
      clearBtn.addEventListener('click', () => {
        this.handlers.onClearHistory();
      });
      actions.appendChild(clearBtn);
    }
    if (actions.children.length > 0) {
      header.appendChild(actions);
    }
    this.wrap.appendChild(header);

    if (displayRows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'wh-empty';
      empty.textContent = isMix
        ? mixBusy
          ? 'Подбираю треки под твой вкус…'
          : 'Пока не удалось собрать подборку — войди в аккаунт SC и нажми «Обновить».'
        : 'Пока пусто — запустите «Мою волну» на главной странице.';
      this.wrap.appendChild(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'wh-list';

    this.imgObserver?.disconnect();
    this.imgQueue = [];
    this.imgInFlight = 0;
    const queuedImgs = new WeakSet<HTMLImageElement>();
    const enqueueImg = (
      img: HTMLImageElement,
      trackId: number,
      url: string,
      title: string,
      artist: string,
      extTried = false,
    ) => {
      if (queuedImgs.has(img) || img.dataset.owCached === '1') return;
      queuedImgs.add(img);
      this.imgQueue.push({ img, trackId, url, attempt: 0, title, artist, extTried });
      this.pumpImageQueue();
    };
    this.imgObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const img = entry.target as HTMLImageElement;
                if (img.dataset.owCached === '1') {
                  this.imgObserver?.unobserve(img);
                  continue;
                }
                const trackId = Number(img.dataset.owTrackId || '0');
                const url = img.dataset.owSrc;
                const title = img.dataset.owTitle ?? '';
                const artist = img.dataset.owArtist ?? '';
                const extTried = img.dataset.owExtTried === '1';
                this.imgObserver?.unobserve(img);
                if (url) {
                  enqueueImg(img, trackId, url, title, artist, extTried);
                } else {
                  void findExternalArtwork(title, artist).then((ext) => {
                    if (ext && img.isConnected && img.dataset.owCached !== '1') {
                      enqueueImg(img, trackId, ext, title, artist, true);
                    }
                  });
                }
              }
            },
            { rootMargin: '180px' },
          )
        : null;

    for (const item of displayRows) {
      const row = document.createElement('div');
      row.className = 'wh-row';

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'wh-play';
      playBtn.title = 'Воспроизвести в Моей волне';
      playBtn.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style="margin-left:1px"><path d="M8 5v14l11-7z"/></svg>';
      playBtn.addEventListener('click', () => {
        if (isMix && typeof item.mixIndex === 'number') {
          this.handlers.onPlayMixTracks(mixTracks, item.mixIndex);
        } else if (item.historyItem) {
          this.handlers.onPlayItem(item.historyItem);
        }
      });

      const artWrap = document.createElement('div');
      artWrap.className = 'wh-art-wrap';
      artWrap.innerHTML =
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>';
      const img = document.createElement('img');
      img.className = 'wh-art';
      img.alt = '';
      img.dataset.owTrackId = String(item.trackId);
      img.dataset.owTitle = item.title || '';
      img.dataset.owArtist = item.artist || '';

      const cached = getMemoryCachedArtwork(item.trackId);
      if (cached?.dataUrl) {
        img.dataset.owCached = '1';
        img.src = cached.dataUrl;
        img.style.display = 'block';
        artWrap.appendChild(img);
      } else {
        const preferredUrl = cached?.resolvedUrl || item.artworkUrl || '';
        img.style.display = 'none';
        img.dataset.owSrc = preferredUrl;
        if (cached?.resolvedUrl && cached.resolvedUrl !== item.artworkUrl) {
          img.dataset.owExtTried = '1';
        }
        artWrap.appendChild(img);
        if (this.imgObserver) {
          this.imgObserver.observe(img);
        } else if (preferredUrl) {
          enqueueImg(
            img,
            item.trackId,
            preferredUrl,
            item.title,
            item.artist,
            img.dataset.owExtTried === '1',
          );
        }
      }

      const meta = document.createElement('div');
      meta.className = 'wh-meta';
      const artistA = document.createElement('a');
      artistA.className = 'wh-artist';
      artistA.href = item.artistUrl || '#';
      artistA.textContent = item.artist || 'Неизвестный артист';
      artistA.addEventListener('click', (ev) => {
        if (!item.artistUrl) return;
        ev.preventDefault();
        spaNavigate(item.artistUrl);
      });

      const titleA = document.createElement('a');
      titleA.className = 'wh-track';
      titleA.href = item.permalinkUrl || '#';
      titleA.textContent = item.title;
      titleA.addEventListener('click', (ev) => {
        if (!item.permalinkUrl) return;
        ev.preventDefault();
        spaNavigate(item.permalinkUrl);
      });
      meta.appendChild(artistA);
      meta.appendChild(titleA);

      const right = document.createElement('div');
      right.className = 'wh-right';
      if (item.genre) {
        const genre = document.createElement('span');
        genre.className = 'wh-genre';
        genre.textContent = item.genre;
        right.appendChild(genre);
      }
      const dur = document.createElement('span');
      dur.textContent = fmtTime(item.duration);
      right.appendChild(dur);
      if (item.playedAt) {
        const ago = document.createElement('span');
        ago.textContent = fmtRelRu(item.playedAt);
        right.appendChild(ago);
      }

      row.appendChild(playBtn);
      row.appendChild(artWrap);
      row.appendChild(meta);
      row.appendChild(right);
      list.appendChild(row);
    }

    this.wrap.appendChild(list);
  }
}
