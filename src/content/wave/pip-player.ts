import { findExternalArtwork } from '../../shared/artwork-fallback';
import type { LyricLine } from '../../shared/lyrics';

export interface PipState {
  trackKey?: string;
  title: string;
  artist: string;
  artworkUrl: string;
  fallbackArtworkUrl?: string;
  accentColor?: string;
  playing: boolean;
  liked: boolean;
  currentTime: number;
  duration: number;
  activeLyric: string;
  lyricLine?: LyricLine | null;
  lyricLineKey?: string;
  lyricWordIndex?: number;
  nextLyric?: string;
  isWave: boolean;
}

export interface PipHandlers {
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleLike: () => void;
  onDislike: () => void;
  onClose?: () => void;
}

interface DocumentPiP {
  requestWindow(opts?: { width?: number; height?: number }): Promise<Window>;
  window?: Window | null;
}

function getDocPiP(): DocumentPiP | null {
  const w = window as unknown as { documentPictureInPicture?: DocumentPiP };
  return w.documentPictureInPicture ?? null;
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Always-on-top floating mini-player using Chrome/Edge/Brave/Opera Document Picture-in-Picture API
 * with smooth, larger word-by-word karaoke highlighting.
 */
export class PipMiniPlayer {
  private pipWin: Window | null = null;
  private handlers: PipHandlers;
  private state: PipState | null = null;
  private lastLineKey = '';
  private lastWordIdx = -2;
  private lastNextText = '';
  private lastArtTrackKey = '';
  private artAttemptedKey = '';
  private artRetried = false;
  private artExtTried = false;
  private resolvedArtUrl = '';
  private resolvedArtKey = '';

  constructor(handlers: PipHandlers) {
    this.handlers = handlers;
  }

  isSupported(): boolean {
    return Boolean(getDocPiP());
  }

  isOpen(): boolean {
    return Boolean(this.pipWin && !this.pipWin.closed);
  }

  async toggle(initialState: PipState): Promise<{ ok: boolean; reason?: string }> {
    if (this.isOpen()) {
      this.close();
      return { ok: true };
    }
    const api = getDocPiP();
    if (!api) {
      return { ok: false, reason: 'Браузер не поддерживает Picture-in-Picture для окон' };
    }
    try {
      const win = await api.requestWindow({ width: 410, height: 264 });
      this.pipWin = win;
      this.lastLineKey = '';
      this.lastWordIdx = -2;
      this.lastNextText = '';
      this.lastArtTrackKey = '';
      this.artAttemptedKey = '';
      this.artRetried = false;
      this.artExtTried = false;
      this.resolvedArtUrl = '';
      this.resolvedArtKey = '';
      this.setupWindow(win);
      this.update(initialState);
      win.addEventListener('pagehide', () => {
        this.pipWin = null;
        this.handlers.onClose?.();
      });
      return { ok: true };
    } catch {
      return { ok: false, reason: 'Не удалось открыть окно Picture-in-Picture' };
    }
  }

  close(): void {
    const win = this.pipWin;
    this.pipWin = null;
    try {
      win?.close();
    } catch {
      // Ignore
    }
    this.handlers.onClose?.();
  }

  private setupWindow(win: Window): void {
    const doc = win.document;
    doc.title = 'ouWave — Мини-плеер';
    doc.body.innerHTML = '';

    const style = doc.createElement('style');
    style.textContent = `
      :root {
        --pip-accent: #ff5500;
      }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #0d0d12;
        color: #fff;
        font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        user-select: none;
      }
      .bg {
        position: fixed;
        inset: -28px;
        background-size: cover;
        background-position: center;
        filter: blur(30px) saturate(1.45) brightness(0.32);
        z-index: 0;
        transition: background-image 0.45s ease;
      }
      .card {
        position: relative;
        z-index: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
        padding: 14px 16px 13px 16px;
        gap: 8px;
      }
      .top {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .art {
        width: 54px;
        height: 54px;
        border-radius: 8px;
        object-fit: cover;
        background: rgba(255,255,255,0.08);
        flex-shrink: 0;
        box-shadow: 0 6px 18px rgba(0,0,0,0.45);
      }
      .meta {
        min-width: 0;
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .title {
        font-size: 14.5px;
        font-weight: 700;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .artist {
        font-size: 12px;
        color: rgba(255,255,255,0.72);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .lyric-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        min-height: 60px;
        padding: 4px 6px;
        gap: 4px;
      }
      .lyric-active {
        font-size: 16.5px;
        font-weight: 800;
        line-height: 1.28;
        letter-spacing: -0.01em;
        color: #ffffff;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        text-shadow: 0 2px 14px rgba(0, 0, 0, 0.55);
        animation: pipLineIn 0.34s cubic-bezier(0.22, 1, 0.36, 1);
      }
      @keyframes pipLineIn {
        from { opacity: 0.15; transform: translateY(8px) scale(0.985); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .lyric-word {
        display: inline-block;
        color: rgba(255, 255, 255, 0.42);
        transform: scale(1);
        transform-origin: center;
        transition: color 0.18s cubic-bezier(0.22, 1, 0.36, 1),
                    opacity 0.18s ease,
                    transform 0.2s cubic-bezier(0.22, 1, 0.36, 1),
                    text-shadow 0.2s ease;
        will-change: transform, color;
      }
      .lyric-word.past {
        color: rgba(255, 255, 255, 0.96);
      }
      .lyric-word.active {
        color: #ffffff;
        transform: scale(1.06);
        text-shadow: 0 0 14px color-mix(in srgb, var(--pip-accent) 75%, white 25%),
                     0 2px 10px rgba(0, 0, 0, 0.55);
      }
      .lyric-next {
        font-size: 12px;
        font-weight: 600;
        color: rgba(255, 255, 255, 0.42);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
        min-height: 15px;
        transition: opacity 0.28s ease;
      }
      .seek-row {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 10.5px;
        color: rgba(255,255,255,0.68);
        font-variant-numeric: tabular-nums;
      }
      .seek {
        flex: 1;
        height: 14px;
        display: flex;
        align-items: center;
        cursor: pointer;
      }
      .seek-bg {
        position: relative;
        width: 100%;
        height: 3.5px;
        border-radius: 99px;
        background: rgba(255,255,255,0.22);
        overflow: hidden;
      }
      .seek-fill {
        position: absolute;
        inset: 0 auto 0 0;
        background: var(--pip-accent);
        width: 0%;
        border-radius: 99px;
        transition: width 0.08s linear;
      }
      .controls {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
      }
      button {
        border: none;
        background: rgba(255,255,255,0.1);
        color: #fff;
        width: 32px;
        height: 32px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: transform 0.12s ease, background-color 0.14s ease, color 0.14s ease;
      }
      button:hover { background: rgba(255,255,255,0.2); transform: scale(1.06); }
      button:active { transform: scale(0.95); }
      button.play {
        width: 40px;
        height: 40px;
        background: var(--pip-accent);
      }
      button.play:hover { filter: brightness(1.1); }
      button.liked {
        color: var(--pip-accent);
        background: rgba(255,255,255,0.16);
      }
    `;
    doc.head.appendChild(style);

    doc.body.innerHTML = `
      <div class="bg" id="pip-bg"></div>
      <div class="card">
        <div class="top">
          <img class="art" id="pip-art" alt="" />
          <div class="meta">
            <div class="title" id="pip-title">ouWave</div>
            <div class="artist" id="pip-artist">SoundCloud</div>
          </div>
        </div>
        <div class="lyric-box">
          <div class="lyric-active" id="pip-lyric"></div>
          <div class="lyric-next" id="pip-next"></div>
        </div>
        <div class="seek-row">
          <span id="pip-cur">0:00</span>
          <div class="seek" id="pip-seek"><div class="seek-bg"><div class="seek-fill" id="pip-fill"></div></div></div>
          <span id="pip-dur">0:00</span>
        </div>
        <div class="controls">
          <button id="pip-dislike" title="Не моё">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17"/></svg>
          </button>
          <button id="pip-prev" title="Назад">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>
          </button>
          <button id="pip-play" class="play" title="Пуск / Пауза"></button>
          <button id="pip-next-btn" title="Далее">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zm-10 0 8.5 6L6 18z"/></svg>
          </button>
          <button id="pip-like" title="Лайк">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
          </button>
        </div>
      </div>
    `;

    const artEl = doc.getElementById('pip-art') as HTMLImageElement | null;
    const bgEl = doc.getElementById('pip-bg') as HTMLElement | null;
    if (artEl) {
      artEl.onload = () => {
        artEl.style.visibility = 'visible';
        const loaded = artEl.currentSrc || artEl.src;
        if (bgEl && loaded) {
          bgEl.style.backgroundImage = `url("${loaded.replace(/"/g, '%22')}")`;
        }
        if (loaded && this.state) {
          this.resolvedArtKey = this.state.trackKey ?? `${this.state.artist}|${this.state.title}`;
          this.resolvedArtUrl = loaded;
        }
      };
      artEl.onerror = () => {
        const curState = this.state;
        if (!curState) return;
        const key = curState.trackKey ?? `${curState.artist}|${curState.title}`;
        if (!this.artRetried && curState.artworkUrl) {
          this.artRetried = true;
          const retryUrl = curState.artworkUrl;
          win.setTimeout(() => {
            if (!this.isOpen() || !this.state) return;
            const nowKey = this.state.trackKey ?? `${this.state.artist}|${this.state.title}`;
            if (nowKey === key) artEl.src = retryUrl;
          }, 450);
          return;
        }
        if (!this.artExtTried) {
          this.artExtTried = true;
          void findExternalArtwork(curState.title, curState.artist).then((found) => {
            if (!this.isOpen() || !this.state) return;
            const nowKey = this.state.trackKey ?? `${this.state.artist}|${this.state.title}`;
            if (nowKey !== key) return;
            if (found) {
              this.resolvedArtKey = key;
              this.resolvedArtUrl = found;
              artEl.src = found;
            } else if (curState.fallbackArtworkUrl) {
              this.resolvedArtKey = key;
              this.resolvedArtUrl = curState.fallbackArtworkUrl;
              artEl.src = curState.fallbackArtworkUrl;
            } else {
              artEl.style.visibility = 'hidden';
            }
          });
          return;
        }
        if (curState.fallbackArtworkUrl && artEl.src !== curState.fallbackArtworkUrl) {
          this.resolvedArtKey = key;
          this.resolvedArtUrl = curState.fallbackArtworkUrl;
          artEl.src = curState.fallbackArtworkUrl;
        } else {
          artEl.style.visibility = 'hidden';
        }
      };
    }

    doc.getElementById('pip-play')?.addEventListener('click', () => this.handlers.onTogglePlay());
    doc.getElementById('pip-prev')?.addEventListener('click', () => this.handlers.onPrev());
    doc.getElementById('pip-next-btn')?.addEventListener('click', () => this.handlers.onNext());
    doc.getElementById('pip-like')?.addEventListener('click', () => this.handlers.onToggleLike());
    doc.getElementById('pip-dislike')?.addEventListener('click', () => this.handlers.onDislike());
    doc.getElementById('pip-seek')?.addEventListener('click', (ev) => {
      const el = ev.currentTarget as HTMLElement;
      const r = el.getBoundingClientRect();
      const dur = this.state?.duration ?? 0;
      if (r.width > 0 && dur > 0) {
        const ratio = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
        this.handlers.onSeek(ratio * dur);
      }
    });
  }

  update(state: PipState): void {
    this.state = state;
    if (!this.isOpen() || !this.pipWin) return;
    const doc = this.pipWin.document;

    if (state.accentColor) {
      doc.documentElement.style.setProperty('--pip-accent', state.accentColor);
    }

    const bg = doc.getElementById('pip-bg') as HTMLElement | null;
    const art = doc.getElementById('pip-art') as HTMLImageElement | null;
    const artKey = state.trackKey ?? `${state.artist}|${state.title}`;
    if (artKey !== this.lastArtTrackKey) {
      this.lastArtTrackKey = artKey;
      this.artAttemptedKey = '';
      this.artRetried = false;
      this.artExtTried = false;
      this.resolvedArtKey = '';
      this.resolvedArtUrl = '';
      if (art) {
        art.style.visibility = 'hidden';
        art.removeAttribute('src');
      }
      if (bg) bg.style.backgroundImage = '';
    }

    // Prefer already-loaded resolved URL so 70ms tick never overwrites a working fallback cover!
    const desiredArt =
      this.resolvedArtKey === artKey && this.resolvedArtUrl
        ? this.resolvedArtUrl
        : state.artworkUrl || '';

    if (art) {
      if (desiredArt) {
        if (this.artAttemptedKey !== `${artKey}|${desiredArt}`) {
          this.artAttemptedKey = `${artKey}|${desiredArt}`;
          art.src = desiredArt;
          if (bg) bg.style.backgroundImage = `url("${desiredArt.replace(/"/g, '%22')}")`;
        }
      } else if (!this.artExtTried) {
        // Track has no artworkUrl at all -> search Apple Music / Deezer directly from PiP!
        this.artExtTried = true;
        void findExternalArtwork(state.title, state.artist).then((found) => {
          if (!this.isOpen() || !this.state) return;
          const nowKey = this.state.trackKey ?? `${this.state.artist}|${this.state.title}`;
          if (nowKey !== artKey) return;
          const pick = found || state.fallbackArtworkUrl || '';
          if (pick) {
            this.resolvedArtKey = artKey;
            this.resolvedArtUrl = pick;
            this.artAttemptedKey = `${artKey}|${pick}`;
            art.src = pick;
            if (bg) bg.style.backgroundImage = `url("${pick.replace(/"/g, '%22')}")`;
          }
        });
      }
    }

    const title = doc.getElementById('pip-title');
    if (title && title.textContent !== state.title) title.textContent = state.title;
    const artist = doc.getElementById('pip-artist');
    if (artist && artist.textContent !== state.artist) artist.textContent = state.artist;

    // Smooth word-by-word karaoke line rendering (rebuilds spans ONLY when line changes!)
    const lyricEl = doc.getElementById('pip-lyric');
    const lineKey = state.lyricLineKey ?? state.activeLyric;
    const wordIdx = state.lyricWordIndex ?? -1;
    if (lyricEl) {
      if (lineKey !== this.lastLineKey) {
        this.lastLineKey = lineKey;
        this.lastWordIdx = -2;
        const words = state.lyricLine?.words;
        lyricEl.innerHTML = '';
        if (words && words.length > 0) {
          words.forEach((w, idx) => {
            const span = doc.createElement('span');
            span.className = 'lyric-word';
            span.dataset.wi = String(idx);
            span.textContent = w.text;
            lyricEl.appendChild(span);
            if (idx < words.length - 1) {
              lyricEl.appendChild(doc.createTextNode(' '));
            }
          });
        } else {
          lyricEl.textContent = state.activeLyric;
        }
        // Retrigger smooth slide/fade entrance cleanly on line change
        lyricEl.style.animation = 'none';
        void lyricEl.offsetWidth;
        lyricEl.style.animation = '';
      }

      if (wordIdx !== this.lastWordIdx) {
        this.lastWordIdx = wordIdx;
        const spans = lyricEl.querySelectorAll<HTMLSpanElement>('.lyric-word');
        spans.forEach((sp, idx) => {
          sp.classList.toggle('past', wordIdx >= 0 && idx < wordIdx);
          sp.classList.toggle('active', wordIdx >= 0 && idx === wordIdx);
        });
      }
    }

    const nextEl = doc.getElementById('pip-next');
    const nextText = state.nextLyric ?? '';
    if (nextEl && nextText !== this.lastNextText) {
      this.lastNextText = nextText;
      nextEl.textContent = nextText;
    }

    const cur = doc.getElementById('pip-cur');
    if (cur) cur.textContent = fmt(state.currentTime);
    const dur = doc.getElementById('pip-dur');
    if (dur) dur.textContent = fmt(state.duration);
    const fill = doc.getElementById('pip-fill') as HTMLElement | null;
    if (fill) {
      const pct = state.duration > 0 ? Math.min(100, (state.currentTime / state.duration) * 100) : 0;
      fill.style.width = `${pct}%`;
    }

    const play = doc.getElementById('pip-play');
    if (play) {
      const targetKey = state.playing ? 'pause' : 'play';
      if (play.dataset.state !== targetKey) {
        play.dataset.state = targetKey;
        play.innerHTML = state.playing
          ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>'
          : '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style="margin-left:2px"><path d="M8 5v14l11-7z"/></svg>';
      }
    }

    const like = doc.getElementById('pip-like');
    if (like) like.classList.toggle('liked', state.liked);

    const dislike = doc.getElementById('pip-dislike') as HTMLElement | null;
    if (dislike) dislike.style.display = state.isWave ? 'inline-flex' : 'none';
  }
}
