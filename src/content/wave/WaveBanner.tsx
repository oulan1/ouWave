import { useEffect, useRef, useState } from 'preact/hooks';
import { captureArtworkToCache, getMemoryCachedArtwork } from '../../shared/artwork-cache';
import { findExternalArtwork } from '../../shared/artwork-fallback';
import { ACTIVITY_OPTIONS, LANGUAGE_OPTIONS, MOOD_OPTIONS, SC_GENRES } from '../../shared/genres';
import type {
  ActivityMode,
  LanguageFilter,
  MoodMode,
  ScTrack,
  WaveFilters,
} from '../../shared/types';
import type { SiteTheme } from '../theme';
import type { WavePalette } from './palette';

export interface WaveBannerProps {
  theme: SiteTheme;
  track: ScTrack | null;
  playing: boolean;
  loading: boolean;
  liked: boolean;
  canGoBack: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  volume: number;
  muted: boolean;
  filters: WaveFilters;
  palette: WavePalette;
  statusMessage: string | null;
  syncPulse?: boolean;
  hasLyrics?: boolean;
  tasteOnlyMode?: boolean;
  oledEnabled?: boolean;
  liquidGlassIntensity?: number;
  accentColor?: string;
  defaultPlaylistTitle?: string;
  addedToPlaylist?: boolean;
  getAudioBands: () => { bass: number; mid: number; treble: number; beat: number };
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolume: (v: number) => void;
  onToggleMute: () => void;
  onToggleLike: () => void;
  onDislike: () => void;
  onAddToPlaylist?: () => void;
  onOpenLyrics?: () => void;
  onTogglePip?: () => void;
  onChangeFilters: (next: WaveFilters) => void;
  onCoverLoaded?: (trackId: number, coverUrl: string) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function navigateSpa(url: string, ev: MouseEvent): void {
  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button !== 0) return;
  try {
    const parsed = new URL(url, location.origin);
    if (parsed.origin !== location.origin) return;
    ev.preventDefault();
    history.pushState({}, '', parsed.pathname + parsed.search + parsed.hash);
    window.dispatchEvent(new PopStateEvent('popstate'));
  } catch {
    // Allow default navigation
  }
}

export function WaveBanner(props: WaveBannerProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [genreQuery, setGenreQuery] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(0);

  // Canvas animated wave (pauses immediately when hidden or paused!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let disposed = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    };

    const drawFrame = () => {
      const w = canvas.width;
      const h = canvas.height;
      if (w === 0 || h === 0) return;

      const bands = props.playing ? props.getAudioBands() : { bass: 0, mid: 0, treble: 0, beat: 0 };
      const hasAudio = bands.bass > 0.002 || bands.mid > 0.002;

      // Calm, silky flow — keeps gentle ambient breathing even when idle or paused!
      const speedStep = props.playing
        ? 0.009 + (hasAudio ? bands.bass * 0.009 : 0.002)
        : 0.0042;
      phaseRef.current += speedStep;
      const t = phaseRef.current;

      // Beat breathing factor (smooth kick lift without jitter)
      const kick = hasAudio
        ? bands.beat * 0.55 + bands.bass * 0.45
        : Math.sin(t * 0.9) * 0.09 + 0.1;
      const breath = 1 + kick * 0.55;

      ctx.clearRect(0, 0, w, h);

      const accentHex =
        props.accentColor && /^#[0-9a-fA-F]{6}$/.test(props.accentColor)
          ? props.accentColor
          : '#ff5500';
      const isDefaultPalette =
        props.palette.primary.toLowerCase() === '#ff5500' || !props.track;
      const primaryColor = isDefaultPalette ? accentHex : props.palette.primary;
      const secondaryColor = isDefaultPalette ? accentHex : props.palette.secondary;
      const crestColor = accentHex;

      // Soft ambient backdrop gradient blending cover colors + chosen accent color
      const bgGrad = ctx.createLinearGradient(0, 0, w, h);
      bgGrad.addColorStop(0, primaryColor + '38');
      bgGrad.addColorStop(0.55, secondaryColor + '26');
      bgGrad.addColorStop(1, accentHex + '36');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Beat-synced radial glow orbs that breathe gently with kick drum
      const orbRadius = Math.max(w, h) * (0.28 + kick * 0.14);
      const orb1 = ctx.createRadialGradient(w * 0.22, h * 0.52, 0, w * 0.22, h * 0.52, orbRadius);
      orb1.addColorStop(0, primaryColor + (hasAudio ? '55' : '38'));
      orb1.addColorStop(1, primaryColor + '00');
      ctx.fillStyle = orb1;
      ctx.fillRect(0, 0, w, h);

      const orb2 = ctx.createRadialGradient(w * 0.78, h * 0.46, 0, w * 0.78, h * 0.46, orbRadius * 0.92);
      orb2.addColorStop(0, accentHex + (hasAudio ? '4a' : '2f'));
      orb2.addColorStop(1, accentHex + '00');
      ctx.fillStyle = orb2;
      ctx.fillRect(0, 0, w, h);

      // Calm layered silk ribbons reacting softly to bass/mid/treble
      const layers = [
        {
          amp: h * (0.11 + bands.bass * 0.085) * (hasAudio ? breath : 1),
          freq: 0.0052,
          speed: 0.85,
          alpha: 0.24 + kick * 0.08,
          color: primaryColor,
          yBase: h * (0.64 - kick * 0.045),
        },
        {
          amp: h * (0.085 + bands.mid * 0.065) * (hasAudio ? 1 + bands.mid * 0.35 : 1),
          freq: 0.0074,
          speed: -0.62,
          alpha: 0.19 + kick * 0.07,
          color: accentHex,
          yBase: h * (0.72 - kick * 0.03),
        },
        {
          amp: h * (0.06 + bands.treble * 0.05),
          freq: 0.0096,
          speed: 1.05,
          alpha: 0.15,
          color: secondaryColor,
          yBase: h * 0.8,
        },
      ];

      for (const layer of layers) {
        ctx.beginPath();
        ctx.moveTo(0, h);
        const step = Math.max(8, Math.floor(w / 72));
        for (let x = 0; x <= w; x += step) {
          const y =
            layer.yBase +
            Math.sin(x * layer.freq + t * layer.speed) * layer.amp +
            Math.sin(x * layer.freq * 0.42 - t * layer.speed * 0.65) * (layer.amp * 0.38);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = layer.color;
        ctx.globalAlpha = Math.min(0.45, layer.alpha);
        ctx.fill();
      }

      // Subtle glowing crest line along the middle silk wave on kicks
      ctx.beginPath();
      const crestStep = Math.max(8, Math.floor(w / 72));
      const crestAmp = h * (0.085 + bands.bass * 0.07);
      for (let x = 0; x <= w; x += crestStep) {
        const y =
          h * (0.68 - kick * 0.04) +
          Math.sin(x * 0.0062 + t * 0.72) * crestAmp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = crestColor;
      ctx.lineWidth = 1.2 + kick * 1.1;
      ctx.globalAlpha = 0.22 + kick * 0.28;
      ctx.stroke();
      ctx.globalAlpha = 1;
    };

    const tick = () => {
      if (disposed || document.hidden) {
        rafId = null;
        return;
      }
      drawFrame();
      rafId = requestAnimationFrame(tick);
    };

    const syncAnimation = () => {
      drawFrame();
      if (!document.hidden) {
        if (rafId === null) rafId = requestAnimationFrame(tick);
      } else if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    resize();
    syncAnimation();

    const onVisibility = () => syncAnimation();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      resize();
      drawFrame();
    }) : null;
    ro?.observe(canvas);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [props.playing, props.palette.primary, props.palette.secondary, props.palette.accent, props.accentColor, props.track?.id]);

  const progressPct = props.duration > 0 ? Math.min(100, (props.currentTime / props.duration) * 100) : 0;
  const bufferPct = props.duration > 0 ? Math.min(100, (props.buffered / props.duration) * 100) : 0;

  const [failedArtUrls, setFailedArtUrls] = useState<string[]>([]);
  const [extArt, setExtArt] = useState<{ trackId: number; url: string } | null>(null);
  useEffect(() => {
    setFailedArtUrls([]);
    setExtArt((prev) => (prev && prev.trackId === props.track?.id ? prev : null));
  }, [props.track?.id]);
  const realArtUrl = props.track?.artwork_url ?? '';
  const avatarFallbackUrl = props.track?.user?.avatar_url ?? '';
  const extUrlForTrack =
    props.track && extArt?.trackId === props.track.id ? extArt.url : '';
  // Prefer real track cover + Apple Music / Deezer cover before falling back to artist avatar!
  const allArtCandidates = [realArtUrl, extUrlForTrack, avatarFallbackUrl].filter(
    (u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx,
  );
  const artwork = allArtCandidates.find((u) => !failedArtUrls.includes(u)) ?? '';
  const isAvatarArt =
    Boolean(artwork) &&
    artwork === avatarFallbackUrl &&
    Boolean(realArtUrl || extUrlForTrack);

  // Trigger Apple Music / Deezer cover lookup when real track artwork is missing or failed
  useEffect(() => {
    const t = props.track;
    if (!t) return;
    const realFailed = !realArtUrl || failedArtUrls.includes(realArtUrl);
    if (!realFailed || (extArt && extArt.trackId === t.id)) return;
    const cached = getMemoryCachedArtwork(t.id);
    // Ignore stale cached avatar URLs if the track has its own artwork_url
    const cachedIsAvatar =
      Boolean(avatarFallbackUrl) && cached?.resolvedUrl === avatarFallbackUrl && Boolean(realArtUrl);
    if (
      cached &&
      !cachedIsAvatar &&
      (cached.dataUrl || (cached.resolvedUrl && !failedArtUrls.includes(cached.resolvedUrl)))
    ) {
      setExtArt({ trackId: t.id, url: cached.dataUrl || cached.resolvedUrl! });
      return;
    }
    let cancelled = false;
    void findExternalArtwork(t.title, t.user?.username).then((found) => {
      if (!cancelled && found) {
        setExtArt({ trackId: t.id, url: found });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [props.track?.id, realArtUrl, avatarFallbackUrl, failedArtUrls.length, extArt?.trackId]);

  const visibleGenres = genreQuery.trim()
    ? SC_GENRES.filter((g) => g.toLowerCase().includes(genreQuery.trim().toLowerCase()))
    : SC_GENRES;

  const toggleGenre = (genre: string) => {
    const exists = props.filters.genres.includes(genre);
    const nextGenres = exists
      ? props.filters.genres.filter((g) => g !== genre)
      : [...props.filters.genres, genre];
    props.onChangeFilters({ ...props.filters, genres: nextGenres });
  };

  const handleSeekClick = (ev: MouseEvent) => {
    const el = ev.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || props.duration <= 0) return;
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    props.onSeek(ratio * props.duration);
  };

  const isExpanded = Boolean(props.track) || props.playing || props.loading;

  return (
    <div
      class="ow-root"
      data-theme={props.theme}
      data-oled={props.oledEnabled && props.theme === 'dark' ? '1' : undefined}
      data-lg={props.liquidGlassIntensity && props.liquidGlassIntensity > 0 ? '1' : undefined}
    >
      <section
        class={`ow-banner ${props.syncPulse ? 'sync-pulse' : ''} ${isExpanded ? '' : 'collapsed'}`}
        aria-label="Моя волна"
        onClick={!isExpanded ? props.onTogglePlay : undefined}
      >
        <canvas ref={canvasRef} class="ow-canvas" />
        <div class="ow-scrim" />

        {props.statusMessage && <div class="ow-toast">{props.statusMessage}</div>}

        {!isExpanded ? (
          <div class="ow-collapsed-stage">
            <button
              type="button"
              class="ow-collapsed-play"
              title="Запустить Мою волну"
              aria-label="Запустить Мою волну"
              onClick={(e) => {
                e.stopPropagation();
                props.onTogglePlay();
              }}
            >
              <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" style="margin-left:3px">
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>
            <span class="ow-collapsed-label">Моя волна</span>
          </div>
        ) : (
        <div class="ow-content">
          <div class="ow-left">
            <button
              type="button"
              class="ow-icon-btn"
              title="Предыдущий трек"
              aria-label="Предыдущий трек"
              disabled={!props.canGoBack}
              onClick={props.onPrev}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
              </svg>
            </button>

            <button
              type="button"
              class="ow-play-btn"
              title={props.playing ? 'Пауза' : 'Запустить Мою волну'}
              aria-label={props.playing ? 'Пауза' : 'Воспроизвести Мою волну'}
              onClick={props.onTogglePlay}
            >
              {props.playing ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" style="margin-left:2px">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              class="ow-icon-btn"
              title="Следующий трек"
              aria-label="Следующий трек"
              onClick={props.onNext}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M16 6h2v12h-2zm-10 0 8.5 6L6 18z" />
              </svg>
            </button>

            <div class="ow-art">
              {artwork ? (
                <img
                  key={artwork}
                  src={artwork}
                  alt=""
                  loading="eager"
                  onLoad={(ev) => {
                    // Only cache real track artwork (NEVER artist avatars!)
                    if (props.track?.id && !isAvatarArt && !artwork.startsWith('data:')) {
                      void captureArtworkToCache(
                        props.track.id,
                        ev.currentTarget as HTMLImageElement,
                        artwork,
                      );
                    }
                    if (props.track?.id && !isAvatarArt && props.onCoverLoaded) {
                      props.onCoverLoaded(props.track.id, artwork);
                    }
                  }}
                  onError={() => {
                    const failedUrl = artwork;
                    setFailedArtUrls((prev) =>
                      prev.includes(failedUrl) ? prev : [...prev.slice(-15), failedUrl],
                    );
                  }}
                />
              ) : (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="var(--ow-accent, #ff5500)" opacity="0.8">
                  <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                </svg>
              )}
            </div>
          </div>

          <div class="ow-center">
            <div class="ow-meta-top">
              <span class={`ow-status-dot ${props.playing ? 'playing' : ''}`} />
              <span class="ow-badge">Моя волна</span>
              <span class="ow-hint">
                {props.loading
                  ? 'Подбираю поток…'
                  : props.track?.genre || 'Персональный поток'}
              </span>
            </div>

            <div class="ow-track-row">
              {props.track ? (
                <>
                  <a
                    class="ow-title"
                    href={props.track.permalink_url}
                    onClick={(e) => navigateSpa(props.track!.permalink_url, e)}
                    title={props.track.title}
                  >
                    {props.track.title}
                  </a>
                  <a
                    class="ow-artist"
                    href={props.track.user?.permalink_url || '#'}
                    onClick={(e) => {
                      if (props.track?.user?.permalink_url) {
                        navigateSpa(props.track.user.permalink_url, e);
                      }
                    }}
                    title={props.track.user?.username}
                  >
                    {props.track.user?.username}
                  </a>
                </>
              ) : (
                <span class="ow-title">Нажмите Play, чтобы запустить волну</span>
              )}
            </div>

            <div class="ow-progress-row">
              <span class="ow-time">{formatTime(props.currentTime)}</span>
              <div class="ow-seek" onClick={handleSeekClick} role="slider" aria-label="Перемотка">
                <div class="ow-seek-track">
                  <div class="ow-seek-buffer" style={{ width: `${bufferPct}%` }} />
                  <div class="ow-seek-fill" style={{ width: `${progressPct}%` }} />
                </div>
              </div>
              <span class="ow-time">{formatTime(props.duration)}</span>
            </div>
          </div>

          <div class="ow-right">
            <div class="ow-volume-wrap">
              <button
                type="button"
                class="ow-icon-btn"
                title={props.muted ? 'Включить звук' : 'Выключить звук'}
                aria-label="Громкость"
                onClick={props.onToggleMute}
              >
                {props.muted || props.volume === 0 ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M16.5 12A4.5 4.5 0 0 0 14 8v2.21l2.45 2.45c.03-.2.05-.41.05-.66zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
                  </svg>
                )}
              </button>
              <input
                class="ow-volume-slider"
                type="range"
                min="0"
                max="1"
                step="0.02"
                value={props.muted ? 0 : props.volume}
                aria-label="Уровень громкости"
                onInput={(e) => props.onVolume(Number((e.target as HTMLInputElement).value))}
              />
            </div>

            <button
              type="button"
              class={`ow-icon-btn ${props.liked ? 'active' : ''}`}
              title={
                props.tasteOnlyMode
                  ? props.liked
                    ? 'Убрать оценку (только для волны)'
                    : 'Нравится (только для волны, без лайка в SC)'
                  : props.liked
                    ? 'Убрать лайк'
                    : 'Нравится (синхр. с SoundCloud)'
              }
              aria-label={props.tasteOnlyMode ? 'Нравится' : 'Лайк'}
              disabled={!props.track}
              onClick={props.onToggleLike}
            >
              {props.tasteOnlyMode ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill={props.liked ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2">
                  <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
                </svg>
              ) : (
                <svg width="17" height="17" viewBox="0 0 24 24" fill={props.liked ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2">
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              class="ow-icon-btn dislike"
              title="Не моё (пропустить и запомнить)"
              aria-label="Не моё"
              disabled={!props.track}
              onClick={props.onDislike}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17" />
              </svg>
            </button>

            {props.onAddToPlaylist && (
              <button
                type="button"
                class={`ow-icon-btn ${props.addedToPlaylist ? 'active' : ''}`}
                title={
                  props.defaultPlaylistTitle
                    ? `Добавить в плейлист «${props.defaultPlaylistTitle}»`
                    : 'Добавить в плейлист (выберите его в popup ouWave)'
                }
                aria-label="Добавить в плейлист"
                disabled={!props.track}
                onClick={props.onAddToPlaylist}
              >
                {props.addedToPlaylist ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="8" y1="6" x2="21" y2="6" />
                    <line x1="8" y1="12" x2="15" y2="12" />
                    <line x1="8" y1="18" x2="15" y2="18" />
                    <line x1="3" y1="6" x2="3.01" y2="6" />
                    <line x1="3" y1="12" x2="3.01" y2="12" />
                    <line x1="3" y1="18" x2="3.01" y2="18" />
                    <line x1="19" y1="14" x2="19" y2="20" />
                    <line x1="16" y1="17" x2="22" y2="17" />
                  </svg>
                )}
              </button>
            )}

            {props.hasLyrics && props.onOpenLyrics && (
              <button
                type="button"
                class="ow-icon-btn active"
                title="Текст песни / Караоке (LRCLIB)"
                aria-label="Текст песни"
                onClick={props.onOpenLyrics}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M4 6h16M4 11h12M4 16h8" />
                  <circle cx="18" cy="16" r="2.2" fill="currentColor" stroke="none" />
                </svg>
              </button>
            )}

            {props.onTogglePip && (
              <button
                type="button"
                class="ow-icon-btn"
                title="Картинка-в-картинке (поверх всех окон)"
                aria-label="Картинка-в-картинке"
                onClick={props.onTogglePip}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <rect x="11" y="11" width="9" height="7" rx="1" fill="currentColor" stroke="none" />
                </svg>
              </button>
            )}

            <button
              type="button"
              class={`ow-config-btn ${filtersOpen ? 'open' : ''}`}
              onClick={() => setFiltersOpen((v) => !v)}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <line x1="4" y1="6" x2="20" y2="6" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="18" x2="20" y2="18" />
                <circle cx="9" cy="6" r="2" fill="currentColor" />
                <circle cx="15" cy="12" r="2" fill="currentColor" />
                <circle cx="11" cy="18" r="2" fill="currentColor" />
              </svg>
              <span>Настроить волну</span>
            </button>
          </div>
        </div>
        )}
      </section>

      {filtersOpen && (
        <div class="ow-drawer">
          <div class="ow-filter-row">
            <span class="ow-filter-label">Характер</span>
            <div class="ow-chip-group">
              {MOOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  class={`ow-chip ${props.filters.mood === opt.id ? 'active' : ''}`}
                  onClick={() =>
                    props.onChangeFilters({ ...props.filters, mood: opt.id as MoodMode })
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div class="ow-filter-row">
            <span class="ow-filter-label">Под занятие</span>
            <div class="ow-chip-group">
              {ACTIVITY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  class={`ow-chip ${props.filters.activity === opt.id ? 'active' : ''}`}
                  onClick={() =>
                    props.onChangeFilters({
                      ...props.filters,
                      activity: opt.id as ActivityMode,
                    })
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div class="ow-filter-row">
            <span class="ow-filter-label">Язык</span>
            <div class="ow-chip-group">
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  class={`ow-chip ${props.filters.language === opt.id ? 'active' : ''}`}
                  onClick={() =>
                    props.onChangeFilters({
                      ...props.filters,
                      language: opt.id as LanguageFilter,
                    })
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div class="ow-genres-head">
              <div style="display:flex;align-items:center;gap:10px;">
                <span class="ow-filter-label" style="min-width:auto;">
                  Жанры ({props.filters.genres.length > 0 ? props.filters.genres.length : 'все 30'})
                </span>
                {props.filters.genres.length > 0 && (
                  <button
                    type="button"
                    class="ow-link-reset"
                    onClick={() => props.onChangeFilters({ ...props.filters, genres: [] })}
                  >
                    Сбросить жанры
                  </button>
                )}
              </div>
              <input
                type="text"
                class="ow-genre-search"
                placeholder="Поиск жанра…"
                value={genreQuery}
                onInput={(e) => setGenreQuery((e.target as HTMLInputElement).value)}
              />
            </div>

            <div class="ow-genres-grid">
              {visibleGenres.map((genre) => (
                <button
                  key={genre}
                  type="button"
                  class={`ow-chip ${props.filters.genres.includes(genre) ? 'active' : ''}`}
                  onClick={() => toggleGenre(genre)}
                >
                  {genre}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
