export interface PipState {
  title: string;
  artist: string;
  artworkUrl: string;
  playing: boolean;
  liked: boolean;
  currentTime: number;
  duration: number;
  activeLyric: string;
  isWave: boolean;
}

export interface PipHandlers {
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleLike: () => void;
  onDislike: () => void;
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
 * Always-on-top floating mini-player using Chrome/Edge/Brave/Opera Document Picture-in-Picture API.
 */
export class PipMiniPlayer {
  private pipWin: Window | null = null;
  private handlers: PipHandlers;
  private state: PipState | null = null;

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
      const win = await api.requestWindow({ width: 380, height: 224 });
      this.pipWin = win;
      this.setupWindow(win);
      this.update(initialState);
      win.addEventListener('pagehide', () => {
        this.pipWin = null;
      });
      return { ok: true };
    } catch {
      return { ok: false, reason: 'Не удалось открыть окно Picture-in-Picture' };
    }
  }

  close(): void {
    try {
      this.pipWin?.close();
    } catch {
      // Ignore
    }
    this.pipWin = null;
  }

  private setupWindow(win: Window): void {
    const doc = win.document;
    doc.title = 'ouWave — Мини-плеер';
    doc.body.innerHTML = '';

    const style = doc.createElement('style');
    style.textContent = `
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
        inset: -24px;
        background-size: cover;
        background-position: center;
        filter: blur(28px) saturate(1.4) brightness(0.36);
        z-index: 0;
        transition: background-image 0.35s ease;
      }
      .card {
        position: relative;
        z-index: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
        padding: 14px 16px;
        gap: 8px;
      }
      .top {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .art {
        width: 56px;
        height: 56px;
        border-radius: 6px;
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
        gap: 3px;
      }
      .title {
        font-size: 14px;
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
      .lyric {
        font-size: 12px;
        font-weight: 600;
        color: #ff9a66;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-height: 16px;
        text-align: center;
        opacity: 0.95;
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
        height: 3px;
        border-radius: 99px;
        background: rgba(255,255,255,0.22);
        overflow: hidden;
      }
      .seek-fill {
        position: absolute;
        inset: 0 auto 0 0;
        background: #ff5500;
        width: 0%;
      }
      .controls {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
      }
      button {
        border: none;
        background: rgba(255,255,255,0.08);
        color: #fff;
        width: 32px;
        height: 32px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: transform 0.12s ease, background-color 0.12s ease;
      }
      button:hover { background: rgba(255,255,255,0.18); transform: scale(1.06); }
      button.play {
        width: 40px;
        height: 40px;
        background: #ff5500;
      }
      button.play:hover { background: #ff6a1f; }
      button.liked { color: #ff5500; background: rgba(255,85,0,0.18); }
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
        <div class="lyric" id="pip-lyric"></div>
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
          <button id="pip-next" title="Далее">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zm-10 0 8.5 6L6 18z"/></svg>
          </button>
          <button id="pip-like" title="Лайк">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
          </button>
        </div>
      </div>
    `;

    doc.getElementById('pip-play')?.addEventListener('click', () => this.handlers.onTogglePlay());
    doc.getElementById('pip-prev')?.addEventListener('click', () => this.handlers.onPrev());
    doc.getElementById('pip-next')?.addEventListener('click', () => this.handlers.onNext());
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

    const bg = doc.getElementById('pip-bg') as HTMLElement | null;
    const art = doc.getElementById('pip-art') as HTMLImageElement | null;
    if (state.artworkUrl) {
      if (bg) bg.style.backgroundImage = `url("${state.artworkUrl}")`;
      if (art && art.src !== state.artworkUrl) art.src = state.artworkUrl;
    }

    const title = doc.getElementById('pip-title');
    if (title && title.textContent !== state.title) title.textContent = state.title;
    const artist = doc.getElementById('pip-artist');
    if (artist && artist.textContent !== state.artist) artist.textContent = state.artist;
    const lyric = doc.getElementById('pip-lyric');
    if (lyric && lyric.textContent !== state.activeLyric) lyric.textContent = state.activeLyric;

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
      play.innerHTML = state.playing
        ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>'
        : '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style="margin-left:2px"><path d="M8 5v14l11-7z"/></svg>';
    }

    const like = doc.getElementById('pip-like');
    if (like) like.classList.toggle('liked', state.liked);

    const dislike = doc.getElementById('pip-dislike') as HTMLElement | null;
    if (dislike) dislike.style.display = state.isWave ? 'inline-flex' : 'none';
  }
}
