import { useEffect, useRef, useState } from 'preact/hooks';
import { findActiveLyricIndex, type ParsedLyrics } from '../../shared/lyrics';
import type { SiteTheme } from '../theme';

export interface KaraokeOverlayProps {
  theme: SiteTheme;
  open: boolean;
  title: string;
  artist: string;
  artworkUrl: string;
  accentColor: string;
  lyrics: ParsedLyrics | null;
  loading: boolean;
  currentTime: number;
  duration?: number;
  playing?: boolean;
  liquidGlassIntensity?: number;
  onTogglePlay?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onSeek: (sec: number) => void;
  onClose: () => void;
}

const MODE_LABELS = {
  word: 'Синхр. по словам',
  line: 'Синхр. по строкам',
  plain: 'Текст без синхр.',
} as const;

function fmtSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function KaraokeOverlay(props: KaraokeOverlayProps) {
  const [fullscreen, setFullscreen] = useState(true); // Apple Music fullscreen by default!
  const [fontSize, setFontSize] = useState(32);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledLineRef = useRef<number>(-1);

  const { lineIndex, wordIndex } = findActiveLyricIndex(props.lyrics, props.currentTime);

  useEffect(() => {
    if (!props.open) {
      lastScrolledLineRef.current = -1;
      return;
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.open]);

  useEffect(() => {
    if (!props.open || lineIndex < 0) return;
    if (lastScrolledLineRef.current === lineIndex) return;
    lastScrolledLineRef.current = lineIndex;
    const container = bodyRef.current;
    const lineEl = activeLineRef.current;
    if (!container || !lineEl) return;
    // Scroll ONLY the inner lyrics container — never shift the pinned header/panel/page!
    const targetTop = lineEl.offsetTop - container.clientHeight / 2 + lineEl.offsetHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [props.open, lineIndex]);

  if (!props.open) return null;

  const effectiveSize = fullscreen ? fontSize : Math.max(18, fontSize - 6);
  const pct =
    props.duration && props.duration > 0
      ? Math.max(0, Math.min(100, (props.currentTime / props.duration) * 100))
      : 0;

  return (
    <div
      class={`kr-backdrop ${fullscreen ? 'fullscreen' : ''}`}
      data-theme={props.theme}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) props.onClose();
      }}
    >
      {fullscreen && props.artworkUrl && (
        <div
          class="kr-fs-bg"
          style={{ backgroundImage: `url("${props.artworkUrl}")` }}
        />
      )}

      <div
        class={`kr-panel ${fullscreen ? 'fullscreen' : ''}`}
        data-lg={props.liquidGlassIntensity && props.liquidGlassIntensity > 0 ? '1' : undefined}
        style={{ '--kr-glow-color': `${props.accentColor}44` } as Record<string, string>}
      >
        <div class="kr-glow" />

        <header class="kr-header">
          <div class="kr-track">
            {props.artworkUrl && <img class="kr-art" src={props.artworkUrl} alt="" />}
            <div class="kr-meta">
              <div class="kr-title">{props.title}</div>
              <div class="kr-artist-row">
                <span>{props.artist}</span>
                {props.lyrics && (
                  <span class="kr-mode-badge">{MODE_LABELS[props.lyrics.mode]}</span>
                )}
              </div>
            </div>
          </div>

          <div class="kr-actions">
            <button
              type="button"
              class="kr-btn"
              title={fullscreen ? 'Компактный режим' : 'Во весь экран (Apple Music)'}
              onClick={() => setFullscreen((v) => !v)}
            >
              {fullscreen ? 'Компакт' : '⛶'}
            </button>
            <button
              type="button"
              class="kr-btn"
              title="Уменьшить шрифт"
              onClick={() => setFontSize((s) => Math.max(20, s - 2))}
            >
              A−
            </button>
            <button
              type="button"
              class="kr-btn"
              title="Увеличить шрифт"
              onClick={() => setFontSize((s) => Math.min(48, s + 2))}
            >
              A+
            </button>
            <button type="button" class="kr-btn" title="Закрыть (Esc)" onClick={props.onClose}>
              ×
            </button>
          </div>
        </header>

        <div class="kr-body" ref={bodyRef}>
          {props.loading ? (
            <div class="kr-empty">Ищу текст на LRCLIB…</div>
          ) : !props.lyrics ? (
            <div class="kr-empty">Текст для этого трека не найден на LRCLIB.</div>
          ) : (
            props.lyrics.lines.map((line, idx) => {
              if (!line.text) {
                return <div key={idx} class="kr-line spacer" />;
              }

              if (props.lyrics!.mode === 'plain') {
                return (
                  <div key={idx} class="kr-line plain" style={{ fontSize: `${Math.max(15, fontSize - 5)}px` }}>
                    {line.text}
                  </div>
                );
              }

              const isActive = idx === lineIndex;
              const isPast = lineIndex >= 0 && idx < lineIndex;

              return (
                <div
                  key={idx}
                  ref={isActive ? activeLineRef : undefined}
                  class={`kr-line synced ${isActive ? 'active' : isPast ? 'past' : ''}`}
                  style={{ fontSize: `${effectiveSize}px` }}
                  onClick={() => props.onSeek(line.time)}
                  title="Нажмите, чтобы перемотать к этой строке"
                >
                  {props.lyrics!.mode === 'word' && line.words && isActive ? (
                    line.words.map((w, wIdx) => (
                      <span
                        key={wIdx}
                        class={`kr-word ${wIdx < wordIndex ? 'sung' : wIdx === wordIndex ? 'current' : ''}`}
                      >
                        {w.text}
                      </span>
                    ))
                  ) : (
                    line.text
                  )}
                </div>
              );
            })
          )}
        </div>

        <footer class="kr-footer">
          {props.duration && props.duration > 0 ? (
            <div class="kr-mini-controls">
              {props.onPrev && (
                <button type="button" class="kr-btn" onClick={props.onPrev} title="Предыдущий">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>
                </button>
              )}
              {props.onTogglePlay && (
                <button type="button" class="kr-btn kr-play" onClick={props.onTogglePlay} title="Пуск / Пауза">
                  {props.playing ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                  )}
                </button>
              )}
              {props.onNext && (
                <button type="button" class="kr-btn" onClick={props.onNext} title="Следующий">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zm-10 0 8.5 6L6 18z"/></svg>
                </button>
              )}
              <span class="kr-time">{fmtSec(props.currentTime)}</span>
              <div
                class="kr-progress"
                onClick={(e) => {
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  if (r.width > 0 && props.duration) {
                    const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                    props.onSeek(ratio * props.duration);
                  }
                }}
              >
                <div class="kr-progress-fill" style={{ width: `${pct}%` }} />
              </div>
              <span class="kr-time">{fmtSec(props.duration)}</span>
            </div>
          ) : (
            <span>
              {props.lyrics && props.lyrics.mode !== 'plain'
                ? 'Нажмите на любую строку, чтобы перемотать'
                : 'Источник текстов'}
            </span>
          )}
          <a href="https://lrclib.net" target="_blank" rel="noreferrer">
            lrclib.net
          </a>
        </footer>
      </div>
    </div>
  );
}
