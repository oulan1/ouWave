import { render } from 'preact';
import {
  clearArtworkMemoryCache,
  getMemoryCachedArtwork,
  hydrateArtworkCache,
  notifyArtworkEvicted,
} from '../shared/artwork-cache';
import {
  addWeight,
  applyTasteBaseline,
  applyWeeklyDecayIfDue,
  banTrack,
  clearCustomWallpaper,
  clearSessionHistory,
  getAllCachedArtworks,
  getCustomWallpaperMedia,
  getListeningStatsSummary,
  getSessionHistory,
  getSetting,
  getTasteBaseline,
  getTrackHistoryRecord,
  getWaveDashboardData,
  getWaveFilters,
  loadScoringState,
  pushSessionHistory,
  recordArtistDislike,
  recordListenEvent,
  resetAllWaveData,
  runV101WeightCleanup,
  runV103ColdStartBoost,
  saveCustomWallpaper,
  saveCustomWallpaperMedia,
  saveWaveFilters,
  unbanTrack,
  unmuteArtist,
  upsertTrackHistory,
  type StoredWallpaperMedia,
  type TasteBaseline,
} from '../shared/db';
import { parseTrackTags } from '../shared/filters';
import { ACTIVITY_PROFILE, isDisplayableGenre, normalizeGenre } from '../shared/genres';
import { HotHistoryCache } from '../shared/lru-history';
import {
  buildWaveQueue,
  createEmptySessionContext,
  recordSessionFeedback,
  type SessionContext,
} from '../shared/recommender';
import {
  addTrackToPlaylistRemote,
  fetchCharts,
  fetchMe,
  fetchOwnedPlaylists,
  fetchRelatedTracks,
  fetchTrackById,
  fetchUserLikes,
  fetchUserTasteTracks,
  resolveTrackById,
  resolveTrackStream,
  searchTracks,
  setTrackLikeRemote,
  upgradeArtworkUrl,
} from '../shared/sc-api';
import {
  scoreAddToPlaylist,
  scoreColdStart,
  scoreDislike,
  scoreLike,
  scorePlaybackEnd,
  scoreReplay,
  scoreSeekBack,
  scoreUnlike,
} from '../shared/scoring';
import { loadOrBuildSmartMix } from '../shared/smart-mixes';
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_CUSTOM_BG_CONFIG,
  DEFAULT_LIQUID_GLASS_CONFIG,
  getStorageValues,
  sanitizeAccentColor,
  sanitizeBoostMultiplier,
  sanitizeCustomBgConfig,
  sanitizeLiquidGlassConfig,
  setAccentColor,
  setAdBlockEnabled,
  setAutoAtmosphereEnabled,
  setBoostMultiplier,
  setCrossfadeSeconds,
  setCustomBgConfig,
  setEqualizerSettings,
  setExperimentalModeEnabled,
  setHideUnavailableTracks,
  setLiquidGlassConfig,
  setLocalizerEnabled,
  setNormalizerEnabled,
  setOledEnabled,
  setRamOptimizationEnabled,
  setSnowEnabled,
  setTasteOnlyMode,
} from '../shared/storage';
import { DEFAULT_EQ_SETTINGS } from '../shared/eq-presets';
import {
  DEFAULT_WAVE_FILTERS,
  STORAGE_KEYS,
  type CustomBackgroundConfig,
  type EqualizerSettings,
  type LiquidGlassConfig,
  type MemoryStats,
  type NativeEqStatus,
  type ResolvedTrackStream,
  type RuntimeMessage,
  type ScTrack,
  type SessionHistoryItem,
  type SessionInfo,
  type WaveFilters,
} from '../shared/types';
import { fetchLrclibLyrics, findActiveLyricIndex, type ParsedLyrics } from '../shared/lyrics';
import { SoundCloudAdBlocker } from './ad-blocker';
import { AccentThemeController } from './accent-theme';
import { AutoAtmosphereController } from './auto-atmosphere';
import { CustomBackgroundController } from './custom-background';
import { DomOptimizer } from './dom-optimizer';
import { UnavailableTracksHider } from './hide-unavailable';
import { LiquidGlassController } from './liquid-glass';
import { OledModeController } from './oled-mode';
import { SnowOverlay } from './snow-overlay';
import { WaveHistoryTab } from './history/wave-history-tab';
import { SupporterBadges } from './supporter-badges';
import { SettingsEqualizer } from './eq/SettingsEqualizer';
import eqCss from './eq/eq.css';
import { KaraokeOverlay } from './lyrics/KaraokeOverlay';
import karaokeCss from './lyrics/karaoke.css';
import { observeSiteTheme, type SiteTheme } from './theme';
import { WaveAudioPlayer } from './wave/audio-engine';
import { BottomPlayerSync, readSoundCloudVolume } from './wave/bottom-player-sync';
import { DEFAULT_SC_PALETTE, extractArtworkPalette, type WavePalette } from './wave/palette';
import { PipMiniPlayer } from './wave/pip-player';
import {
  TrackPageSync,
  readBottomPlayerMeta,
  readTrackPageArtwork,
  readTrackPageMeta,
} from './wave/track-page-sync';
import { WaveBanner } from './wave/WaveBanner';
import { VolumeBoostBar } from './wave/volume-boost-ui';
import waveCss from './wave/wave.css';

const WAVE_HOST_ID = 'ouwave-wave-host';
const EQ_HOST_ID = 'ouwave-eq-host';
const KARAOKE_HOST_ID = 'ouwave-karaoke-host';

function isWaveRoute(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/' || clean === '/discover' || clean === '/feed' || clean === '/home';
}

function isSettingsRoute(pathname: string): boolean {
  if (pathname.startsWith('/signin')) return false;
  return (
    pathname === '/settings' ||
    pathname.startsWith('/settings/') ||
    pathname === '/you/settings' ||
    pathname.startsWith('/you/settings/') ||
    pathname === '/account/settings' ||
    pathname.startsWith('/account/settings/')
  );
}

function detectSiteFontFamily(): string {
  const probe =
    document.querySelector('header .header__navMenu a') ??
    document.querySelector('#content h1, #content h2, #content') ??
    document.body;
  if (!probe) return "'Soehne', 'SoundCloud Sans', 'Inter', system-ui, -apple-system, sans-serif";
  const computed = getComputedStyle(probe).fontFamily?.trim();
  if (!computed || computed.toLowerCase().includes('times')) {
    return "'Soehne', 'SoundCloud Sans', 'Inter', system-ui, -apple-system, sans-serif";
  }
  return computed;
}

class OuWaveContentApp {
  private theme: SiteTheme = 'dark';
  private eqSettings: EqualizerSettings = DEFAULT_EQ_SETTINGS;
  private localizerEnabled = true;
  private adBlockEnabled = true;
  private hideUnavailableTracks = false;
  private normalizerEnabled = false;
  private experimentalModeEnabled = false;
  private boostMultiplier = 1;
  private ramOptimizationEnabled = true;
  private memStats: MemoryStats | null = null;
  private trimStatus: string | null = null;
  private trimStatusTimer: number | null = null;
  private tasteOnlyMode = true;
  private snowEnabled = false;
  private oledEnabled = false;
  private crossfadeSeconds = 0;
  private liquidGlassConfig: LiquidGlassConfig = { ...DEFAULT_LIQUID_GLASS_CONFIG };
  private accentColor = DEFAULT_ACCENT_COLOR;
  private lastEffectiveAccent = DEFAULT_ACCENT_COLOR;
  private autoAtmosphereEnabled = false;
  private bgConfig: CustomBackgroundConfig = { ...DEFAULT_CUSTOM_BG_CONFIG };
  private bgMediaUrl = '';
  private bgIsVideo = false;
  private bgObjectUrl = '';
  private nativePalette: WavePalette = DEFAULT_SC_PALETTE;
  private lastNativeArtUrl = '';
  private crossfadeInProgress = false;
  private bgRefillAbort: AbortController | null = null;
  private waveUserStopped = true;
  private retryTimer: number | null = null;
  private retryAttempt = 0;
  private freshRefreshTrackId: number | null = null;
  private freshRefreshCount = 0;
  private lastFreshRefreshAt = 0;
  private navSeq = 0;
  private lastPrevClickAt = 0;
  private preloadingQueue = false;
  private sessionContext: SessionContext = createEmptySessionContext();
  private lastSkippedGenre = '';
  private consecutiveGenreSkips = 0;
  private defaultPlaylistId: number | null = null;
  private defaultPlaylistTitle = '';
  private addedPlaylistTrackId: number | null = null;
  private addedPlaylistTimer: number | null = null;
  private nativeEqStatus: NativeEqStatus = 'idle';
  private session: SessionInfo = { clientId: null, oauthToken: null, currentUser: null };
  private filters: WaveFilters = { ...DEFAULT_WAVE_FILTERS };

  private domOptimizer = new DomOptimizer();
  private accentTheme = new AccentThemeController();
  private autoAtm = new AutoAtmosphereController();
  private customBg = new CustomBackgroundController();
  private liquidGlass = new LiquidGlassController();
  private oledController = new OledModeController();
  private snowOverlay = new SnowOverlay();
  private adBlocker = new SoundCloudAdBlocker();
  private unavailableHider = new UnavailableTracksHider();
  private supporterBadges = new SupporterBadges();
  private boostBar: VolumeBoostBar;
  private historyTab: WaveHistoryTab;
  private pipPlayer: PipMiniPlayer;
  private pipTickTimer: number | null = null;
  private player: WaveAudioPlayer | null = null;
  private hotCache: HotHistoryCache;

  private waveHost: HTMLElement | null = null;
  private waveMountRoot: HTMLElement | null = null;
  private eqHost: HTMLElement | null = null;
  private eqMountRoot: HTMLElement | null = null;
  private karaokeHost: HTMLElement | null = null;
  private karaokeMountRoot: HTMLElement | null = null;

  // Karaoke / Lyrics state
  private karaokeOpen = false;
  private waveLyrics: ParsedLyrics | null = null;
  private waveLyricsTrackId: number | null = null;
  private pageLyrics: ParsedLyrics | null = null;
  private pageLyricsKey = '';
  private bottomNativeLyrics: ParsedLyrics | null = null;
  private bottomNativeLyricsKey = '';
  private karaokeTarget: {
    title: string;
    artist: string;
    artworkUrl: string;
    accentColor: string;
    lyrics: ParsedLyrics | null;
    loading: boolean;
    source: 'wave' | 'native';
  } | null = null;
  private nativeKaraokeTime = 0;
  private nativeKaraokeDuration = 0;
  private nativePlaying = false;
  private nativeTimeTimer: number | null = null;
  private trackPageSync: TrackPageSync;

  // Passive background learning from regular SoundCloud playback & likes
  private knownTracksById = new Map<number, ScTrack>();
  private knownTracksByKey = new Map<string, ScTrack>();
  private nativeLearnKey = '';
  private nativeLearnTrack: ScTrack | null = null;
  private nativeLearnListened = 0;
  private nativeLearnDuration = 0;
  private nativeLearnLastTick: number | null = null;
  private nativeLearnFinalized = false;

  // Wave playback state
  private queue: ScTrack[] = [];
  private currentTrack: ScTrack | null = null;
  private currentStream: ResolvedTrackStream | null = null;
  private currentLiked = false;
  private currentPalette: WavePalette = DEFAULT_SC_PALETTE;
  private currentWaveCoverTrackId = 0;
  private currentWaveCoverUrl = '';
  private playing = false;
  private loading = false;
  private currentTime = 0;
  private duration = 0;
  private buffered = 0;
  private statusMessage: string | null = null;
  private statusTimer: number | null = null;
  private syncPulse = false;
  private syncPulseTimer: number | null = null;
  private waveOwnsBottomBar = false;
  private bottomSync: BottomPlayerSync;
  private rewardedSeekOrReplay = false;
  private historyCursor = -1; // -1 = live queue, 0 = most recent history item, etc.
  private sessionHistoryList: SessionHistoryItem[] = [];
  private recentPlayed: { artistId: number; genre: string; trackId: number }[] = [];
  private coldStartDone = false;
  private baselineSeedIds: number[] = [];
  private seedingPromise: Promise<void> | null = null;
  private pendingMemoryResolver: ((s: MemoryStats) => void) | null = null;
  private pendingTrimResolver: ((n: number) => void) | null = null;
  private routeObserverTimer: number | null = null;
  private lastKnownHref = '';
  private siteFontFamily = "'Soehne', 'SoundCloud Sans', 'Inter', system-ui, -apple-system, sans-serif";

  constructor() {
    this.hotCache = new HotHistoryCache(async (trackId) => {
      return resolveTrackById(trackId, this.session);
    }, 3);
    this.historyTab = new WaveHistoryTab({
      onPlayItem: (item) => {
        void (async () => {
          const resolved = await this.hotCache.resolveHistoryItem(item);
          if (resolved) {
            await this.activateStream(resolved, false);
          } else {
            this.showStatus('Не удалось загрузить трек из истории');
          }
        })();
      },
      onClearHistory: () => {
        void (async () => {
          await clearSessionHistory();
          clearArtworkMemoryCache();
          this.sessionHistoryList = [];
          this.historyCursor = -1;
          this.historyTab.sync(this.sessionHistoryList, this.theme, this.siteFontFamily, this.oledEnabled, this.liquidGlassConfig.intensity > 0);
        })();
      },
      onLoadMix: (id, force) => loadOrBuildSmartMix(id, this.session, force),
      onPlayMixTracks: (tracks, startIndex) => {
        void (async () => {
          const ordered = [...tracks.slice(startIndex), ...tracks.slice(0, startIndex)];
          if (ordered.length === 0) return;
          const first = ordered.shift()!;
          this.queue = ordered;
          this.historyCursor = -1;
          const resolved = await resolveTrackStream(first, this.session);
          if (resolved) {
            await this.activateStream(resolved, true);
            void this.preloadNextStream();
          } else {
            this.showStatus('Не удалось загрузить поток трека');
          }
        })();
      },
    });
    this.bottomSync = new BottomPlayerSync({
      onTogglePlay: () => void this.handleTogglePlay(),
      onPrev: () => void this.playPrevious(),
      onNext: () => void this.playNext(false),
      onSeek: (sec) => this.player?.seekTo(sec),
      onToggleLike: () => void this.handleToggleLike(),
      onVolume: (v) => {
        this.ensurePlayer().setVolume(v);
        this.renderWave();
      },
      onToggleMute: () => {
        const p = this.ensurePlayer();
        p.setMuted(!p.isMuted());
        this.renderWave();
      },
      onInteraction: (label) => this.triggerBottomSyncFeedback(label),
    });
      this.trackPageSync = new TrackPageSync({
      onTogglePlay: () => {
        if (this.waveOwnsBottomBar) {
          void this.handleTogglePlay();
        } else {
          document.querySelector<HTMLButtonElement>('.playControls .playControl')?.click();
        }
      },
      onSeek: (sec) => {
        if (this.waveOwnsBottomBar) {
          this.player?.seekTo(sec);
        } else {
          this.postToMain({ type: 'SEEK_NATIVE', seconds: sec });
          this.nativeKaraokeTime = sec;
          this.syncBottomBar();
        }
      },
      onToggleLike: () => {
        if (this.waveOwnsBottomBar) {
          void this.handleToggleLike();
        } else {
          document.querySelector<HTMLButtonElement>('.playControls .playbackSoundBadge__like')?.click();
        }
      },
      onOpenLyrics: () => void this.openLyricsFromContext(),
      onTogglePip: () => void this.handleTogglePip(),
      onInteraction: (label) => {
        if (this.waveOwnsBottomBar) this.triggerBottomSyncFeedback(label);
      },
    });
    this.pipPlayer = new PipMiniPlayer({
      onTogglePlay: () => {
        if (this.waveOwnsBottomBar) void this.handleTogglePlay();
        else document.querySelector<HTMLButtonElement>('.playControls .playControl')?.click();
      },
      onPrev: () => {
        if (this.waveOwnsBottomBar) void this.playPrevious();
        else document.querySelector<HTMLButtonElement>('.playControls .skipControl__previous')?.click();
      },
      onNext: () => {
        if (this.waveOwnsBottomBar) void this.playNext(false);
        else document.querySelector<HTMLButtonElement>('.playControls .skipControl__next')?.click();
      },
      onSeek: (sec) => {
        if (this.waveOwnsBottomBar) this.player?.seekTo(sec);
        else {
          this.postToMain({ type: 'SEEK_NATIVE', seconds: sec });
          this.nativeKaraokeTime = sec;
        }
      },
      onToggleLike: () => {
        if (this.waveOwnsBottomBar) void this.handleToggleLike();
        else document.querySelector<HTMLButtonElement>('.playControls .playbackSoundBadge__like')?.click();
      },
      onDislike: () => {
        if (this.waveOwnsBottomBar) void this.handleDislike();
      },
      onClose: () => {
        this.stopPipTicker();
        // Always refresh the on-page Wave banner & bottom bar when returning from PiP!
        this.syncMounts();
        this.renderWave();
        this.syncBottomBar();
      },
    });
    this.boostBar = new VolumeBoostBar((next) => {
      const clean = sanitizeBoostMultiplier(next);
      this.boostMultiplier = clean;
      this.applyAudioExtras();
      this.boostBar.setState(this.experimentalModeEnabled, this.boostMultiplier);
      void setBoostMultiplier(clean);
    });
  }

  private triggerBottomSyncFeedback(label: string): void {
    this.syncPulse = true;
    this.showStatus(label, 1800);
    if (this.syncPulseTimer !== null) clearTimeout(this.syncPulseTimer);
    this.syncPulseTimer = window.setTimeout(() => {
      this.syncPulse = false;
      this.renderWave();
    }, 900);
  }

  private postToMain(payload: Record<string, unknown>): void {
    window.postMessage({ source: 'ouwave-content', ...payload }, location.origin);
  }

  private showStatus(msg: string, ms = 3200): void {
    this.statusMessage = msg;
    this.renderWave();
    if (this.statusTimer !== null) clearTimeout(this.statusTimer);
    this.statusTimer = window.setTimeout(() => {
      this.statusMessage = null;
      this.renderWave();
    }, ms);
  }

  async init(): Promise<void> {
    // Load initial persisted settings
    const stored = await getStorageValues();
    this.eqSettings = stored.equalizer;
    this.localizerEnabled = stored.localizerEnabled;
    this.adBlockEnabled = stored.adBlockEnabled;
    this.hideUnavailableTracks = stored.hideUnavailableTracks;
    this.normalizerEnabled = stored.normalizerEnabled;
    this.experimentalModeEnabled = stored.experimentalModeEnabled;
    this.boostMultiplier = stored.experimentalModeEnabled ? stored.boostMultiplier : 1;
    this.ramOptimizationEnabled = stored.ramOptimizationEnabled;
    this.tasteOnlyMode = stored.tasteOnlyMode;
    this.snowEnabled = stored.snowEnabled;
    this.oledEnabled = stored.oledEnabled;
    this.crossfadeSeconds = stored.crossfadeSeconds;
    this.liquidGlassConfig = stored.liquidGlassConfig;
    this.accentColor = stored.accentColor;
    this.autoAtmosphereEnabled = stored.autoAtmosphereEnabled;
    this.bgConfig = stored.customBackground;
    this.defaultPlaylistId = stored.defaultPlaylistId;
    this.defaultPlaylistTitle = stored.defaultPlaylistTitle;
    this.domOptimizer.setEnabled(stored.ramOptimizationEnabled);
    this.adBlocker.setEnabled(stored.adBlockEnabled);
    this.unavailableHider.setEnabled(stored.hideUnavailableTracks);
    this.accentTheme.setColor(this.accentColor);
    this.oledController.setState(this.oledEnabled, this.theme);
    this.syncAutoAtmosphere();
    this.liquidGlass.setState(this.liquidGlassConfig, this.theme, this.oledEnabled);
    this.snowOverlay.setTheme(this.theme);
    this.snowOverlay.setEnabled(this.snowEnabled);
    this.supporterBadges.start();
    void getCustomWallpaperMedia().then((media) => {
      this.applyStoredWallpaper(media);
    });
    this.postToMain({ type: 'SET_RAM_OPT', enabled: stored.ramOptimizationEnabled });
    this.postToMain({ type: 'SET_EQ_SETTINGS', settings: this.eqSettings });
    this.applyAudioExtras();
    this.boostBar.setState(this.experimentalModeEnabled, this.boostMultiplier);

    // Load DB state & run idempotent weight migrations
    await runV101WeightCleanup();
    await runV103ColdStartBoost();
    this.filters = await getWaveFilters();
    this.sessionHistoryList = await getSessionHistory(200);
    hydrateArtworkCache(await getAllCachedArtworks());
    await applyWeeklyDecayIfDue();
    this.siteFontFamily = detectSiteFontFamily();

    // Observe light/dark theme
    observeSiteTheme((nextTheme) => {
      this.theme = nextTheme;
      this.oledController.setState(this.oledEnabled, this.theme);
      this.syncAutoAtmosphere();
      this.liquidGlass.setState(this.liquidGlassConfig, this.theme, this.oledEnabled);
      this.snowOverlay.setTheme(this.theme);
      this.renderWave();
      this.renderEq();
      this.renderKaraoke();
      this.historyTab.sync(this.sessionHistoryList, this.theme, this.siteFontFamily, this.oledEnabled, this.liquidGlassConfig.intensity > 0);
    });

    // Listen to MAIN world messages
    window.addEventListener('message', (event) => this.handleMainMessage(event));
    this.postToMain({ type: 'PING_SESSION' });

    // Listen to storage changes (live sync from popup or other tabs)
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[STORAGE_KEYS.localizerEnabled]) {
        this.localizerEnabled = Boolean(changes[STORAGE_KEYS.localizerEnabled].newValue);
        this.renderEq();
      }
      if (changes[STORAGE_KEYS.ramOptimizationEnabled]) {
        const enabled = Boolean(changes[STORAGE_KEYS.ramOptimizationEnabled].newValue);
        this.ramOptimizationEnabled = enabled;
        this.domOptimizer.setEnabled(enabled);
        this.postToMain({ type: 'SET_RAM_OPT', enabled });
        this.renderEq();
      }
      if (changes[STORAGE_KEYS.adBlockEnabled]) {
        const enabled = Boolean(changes[STORAGE_KEYS.adBlockEnabled].newValue);
        this.adBlockEnabled = enabled;
        this.adBlocker.setEnabled(enabled);
        this.renderEq();
      }
      if (changes[STORAGE_KEYS.hideUnavailableTracks]) {
        const enabled = Boolean(changes[STORAGE_KEYS.hideUnavailableTracks].newValue);
        this.hideUnavailableTracks = enabled;
        this.unavailableHider.setEnabled(enabled);
        this.renderEq();
      }
      if (changes[STORAGE_KEYS.normalizerEnabled]) {
        this.normalizerEnabled = Boolean(changes[STORAGE_KEYS.normalizerEnabled].newValue);
        this.applyAudioExtras();
        this.renderEq();
      }
      if (changes[STORAGE_KEYS.experimentalModeEnabled]) {
        this.experimentalModeEnabled = Boolean(changes[STORAGE_KEYS.experimentalModeEnabled].newValue);
        if (!this.experimentalModeEnabled) this.boostMultiplier = 1;
        this.applyAudioExtras();
        this.boostBar.setState(this.experimentalModeEnabled, this.boostMultiplier);
        this.renderEq();
      }
      if (changes[STORAGE_KEYS.boostMultiplier]) {
        this.boostMultiplier = this.experimentalModeEnabled
          ? sanitizeBoostMultiplier(changes[STORAGE_KEYS.boostMultiplier].newValue)
          : 1;
        this.applyAudioExtras();
        this.boostBar.setState(this.experimentalModeEnabled, this.boostMultiplier);
      }
      if (changes[STORAGE_KEYS.tasteOnlyMode]) {
        this.tasteOnlyMode = Boolean(changes[STORAGE_KEYS.tasteOnlyMode].newValue);
        this.renderWave();
        this.renderEq();
      }
      if (changes[STORAGE_KEYS.snowEnabled]) {
        this.snowEnabled = Boolean(changes[STORAGE_KEYS.snowEnabled].newValue);
        this.snowOverlay.setEnabled(this.snowEnabled);
        this.renderEq();
      }
      if (changes[STORAGE_KEYS.oledEnabled]) {
        this.oledEnabled = Boolean(changes[STORAGE_KEYS.oledEnabled].newValue);
        this.oledController.setState(this.oledEnabled, this.theme);
        this.syncAutoAtmosphere();
        this.liquidGlass.setState(this.liquidGlassConfig, this.theme, this.oledEnabled);
        this.renderWave();
        this.renderEq();
        this.historyTab.sync(this.sessionHistoryList, this.theme, this.siteFontFamily, this.oledEnabled, this.liquidGlassConfig.intensity > 0);
      }
      if (changes[STORAGE_KEYS.autoAtmosphereEnabled]) {
        this.autoAtmosphereEnabled = Boolean(changes[STORAGE_KEYS.autoAtmosphereEnabled].newValue);
        this.syncAutoAtmosphere();
        this.applyEffectiveAccent(true);
        this.renderWave();
        this.renderEq();
        this.renderKaraoke();
      }
      if (changes[STORAGE_KEYS.crossfadeSeconds]) {
        this.crossfadeSeconds = Number(changes[STORAGE_KEYS.crossfadeSeconds].newValue) || 0;
        this.player?.setCrossfadeSeconds(this.crossfadeSeconds);
        this.renderEq();
      }
      if (changes[STORAGE_KEYS.liquidGlassConfig]?.newValue || changes[STORAGE_KEYS.liquidGlassIntensity]) {
        this.liquidGlassConfig = sanitizeLiquidGlassConfig(
          (changes[STORAGE_KEYS.liquidGlassConfig]?.newValue as Partial<LiquidGlassConfig> | undefined) ??
            this.liquidGlassConfig,
          Number(changes[STORAGE_KEYS.liquidGlassIntensity]?.newValue ?? this.liquidGlassConfig.intensity),
        );
        this.liquidGlass.setState(this.liquidGlassConfig, this.theme, this.oledEnabled);
        this.renderWave();
        this.renderEq();
        this.renderKaraoke();
        this.historyTab.sync(
          this.sessionHistoryList,
          this.theme,
          this.siteFontFamily,
          this.oledEnabled,
          this.liquidGlassConfig.intensity > 0,
        );
      }
      if (changes[STORAGE_KEYS.accentColor]) {
        this.accentColor = sanitizeAccentColor(changes[STORAGE_KEYS.accentColor].newValue);
        this.applyEffectiveAccent(true);
        this.renderWave();
        this.renderEq();
        this.renderKaraoke();
      }
      if (changes[STORAGE_KEYS.customBackground]?.newValue) {
        const prevHasImage = this.bgConfig.hasImage;
        const prevMediaType = this.bgConfig.mediaType;
        this.bgConfig = sanitizeCustomBgConfig(
          changes[STORAGE_KEYS.customBackground].newValue as Partial<CustomBackgroundConfig>,
        );
        const mediaChanged =
          prevHasImage !== this.bgConfig.hasImage ||
          prevMediaType !== this.bgConfig.mediaType ||
          (this.bgConfig.hasImage && !this.bgMediaUrl);
        if (mediaChanged) {
          void getCustomWallpaperMedia().then((media) => {
            this.applyStoredWallpaper(media);
          });
        } else {
          this.customBg.setState(this.bgConfig, this.bgMediaUrl, this.bgIsVideo);
          this.renderEq();
        }
      }
      if (changes[STORAGE_KEYS.defaultPlaylistId] || changes[STORAGE_KEYS.defaultPlaylistTitle]) {
        if (changes[STORAGE_KEYS.defaultPlaylistId]) {
          const val = changes[STORAGE_KEYS.defaultPlaylistId].newValue;
          this.defaultPlaylistId = typeof val === 'number' ? val : null;
        }
        if (changes[STORAGE_KEYS.defaultPlaylistTitle]) {
          const t = changes[STORAGE_KEYS.defaultPlaylistTitle].newValue;
          this.defaultPlaylistTitle = typeof t === 'string' ? t : '';
        }
        this.renderWave();
      }
      if (changes[STORAGE_KEYS.equalizer]?.newValue) {
        this.eqSettings = changes[STORAGE_KEYS.equalizer].newValue as EqualizerSettings;
        this.player?.updateEqSettings(this.eqSettings);
        this.postToMain({ type: 'SET_EQ_SETTINGS', settings: this.eqSettings });
        this.renderEq();
      }
    });

    // Listen to popup/background messages
    chrome.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
      void this.handleRuntimeMessage(msg).then(sendResponse);
      return true;
    });

    // Route & DOM resilience observer for SoundCloud SPA
    this.lastKnownHref = location.href;
    this.syncMounts();
    window.addEventListener('popstate', () => this.syncMounts());
    window.addEventListener('hashchange', () => this.syncMounts());

    // Lightweight URL poll guarantees SPA transitions never miss mounting/unmounting
    window.setInterval(() => {
      const hrefChanged = location.href !== this.lastKnownHref;
      if (hrefChanged) {
        this.lastKnownHref = location.href;
      }
      const needWave = isWaveRoute(location.pathname) && !this.waveHost?.isConnected;
      const needEq = isSettingsRoute(location.pathname) && !this.eqHost?.isConnected;
      const needHistoryTab =
        location.pathname.toLowerCase().startsWith('/you') &&
        !document.getElementById('ouwave-history-tab');
      if (hrefChanged || needWave || needEq || needHistoryTab) {
        this.syncMounts();
      } else {
        if (this.waveOwnsBottomBar && this.playing) {
          this.syncBottomBar();
        }
        // Keep lyrics buttons up to date when native SC track changes inside the bottom player
        void this.probeTrackPageLyrics();
        void this.probeBottomPlayerLyrics();
      }
    }, 400);

    // Re-sync Wave banner whenever user switches back to the SoundCloud tab or window focus
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        this.syncMounts();
        this.renderWave();
        this.syncBottomBar();
      }
    });
    window.addEventListener('focus', () => {
      this.syncMounts();
      this.renderWave();
      this.syncBottomBar();
    });

    const mo = new MutationObserver(() => {
      if (this.routeObserverTimer !== null) return;
      this.routeObserverTimer = window.setTimeout(() => {
        this.routeObserverTimer = null;
        this.syncMounts();
      }, 250);
    });
    if (document.body) {
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }

  private ensurePlayer(): WaveAudioPlayer {
    if (this.player) return this.player;
    this.player = new WaveAudioPlayer(
      {
        onStateChange: (s) => {
          this.playing = s.playing;
          this.loading = s.loading;
          this.currentTime = s.currentTime;
          this.duration = s.duration;
          this.buffered = s.buffered;
          if (s.playing && s.currentTime > 0.5) {
            this.clearPlaybackRetry();
          }
          this.renderWave();
        },
        onEnded: () => {
          void this.handleTrackFinished();
        },
        onError: (msg) => {
          this.showStatus(msg, 3500);
          if (!this.waveUserStopped) {
            void this.playNext(true);
          }
        },
        onStreamStuck: (info) => {
          void this.handleStreamStuck(info.reason, info.currentTime);
        },
        onTransitionStuck: () => {
          if (!this.waveUserStopped && !this.player?.isUserPaused() && !this.playing) {
            this.schedulePlaybackRetry();
          }
        },
        onSeekBack: (deltaSec) => {
          void this.handleSeekBack(deltaSec);
        },
        onPrevAction: () => {
          void this.playPrevious();
        },
        onNextAction: () => {
          void this.playNext(false);
        },
        onPauseAction: () => {
          this.waveUserStopped = true;
          this.clearPlaybackRetry();
        },
        onPlayAction: () => {
          this.waveUserStopped = false;
          this.clearPlaybackRetry();
        },
        onRequestCrossfade: (remainingSec) => {
          void this.handleAutoCrossfade(remainingSec);
        },
      },
      this.eqSettings,
      readSoundCloudVolume(),
    );
    this.player.setCrossfadeSeconds(this.crossfadeSeconds);
    this.player.updateAudioExtras(this.normalizerEnabled, this.experimentalModeEnabled ? this.boostMultiplier : 1);
    return this.player;
  }

  private applyAudioExtras(): void {
    const activeBoost = this.experimentalModeEnabled ? this.boostMultiplier : 1;
    this.player?.updateAudioExtras(this.normalizerEnabled, activeBoost);
    this.postToMain({
      type: 'SET_AUDIO_EXTRAS',
      normalizerEnabled: this.normalizerEnabled,
      boostMultiplier: activeBoost,
    });
  }

  private handleMainMessage(event: MessageEvent): void {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || data.source !== 'ouwave-main') return;

    switch (data.type) {
      case 'SESSION_UPDATE': {
        const s = data.session as SessionInfo;
        if (s) {
          this.session = { ...this.session, ...s };
          void this.maybeSeedColdStart();
        }
        break;
      }
      case 'ROUTE_CHANGE':
        this.syncMounts();
        break;
      case 'NATIVE_EQ_STATUS': {
        const nextStatus = (data.status as NativeEqStatus) ?? 'idle';
        const fromIframe = Boolean(data.fromIframe);
        if (nextStatus === 'connected' || this.nativeEqStatus !== 'connected' || !fromIframe) {
          this.nativeEqStatus = nextStatus;
          this.renderEq();
        }
        break;
      }
      case 'NATIVE_PLAYING':
        // Mutual pause: SC native player started -> softly pause My Wave and release bottom player/track hero
        this.waveUserStopped = true;
        this.clearPlaybackRetry();
        this.waveOwnsBottomBar = false;
        this.bottomSync.release();
        this.trackPageSync.release();
        if (this.playing) {
          this.player?.pause();
        }
        break;
      case 'NATIVE_TIME': {
        const info = data.info as {
          currentTime: number;
          duration: number;
          paused: boolean;
          volume: number;
          muted: boolean;
        } | null;
        if (info) {
          this.nativeKaraokeTime = info.currentTime;
          this.nativeKaraokeDuration = info.duration;
          if (this.karaokeOpen && this.karaokeTarget?.source === 'native') {
            this.renderKaraoke();
          }
        }
        break;
      }
      case 'SC_TRACKS_SEEN': {
        const list = data.tracks as Partial<ScTrack>[];
        if (Array.isArray(list)) {
          for (const raw of list) {
            if (typeof raw?.id !== 'number' || !raw.title || !raw.user?.id) continue;
            const full = raw as ScTrack;
            this.rememberSeenTrack(full);
          }
        }
        break;
      }
      case 'NATIVE_LIKE_EVENT': {
        const trackId = Number(data.trackId);
        const liked = Boolean(data.liked);
        if (Number.isFinite(trackId) && trackId > 0) {
          void this.handleNativeLike(trackId, liked);
        }
        break;
      }
      case 'NATIVE_PLAY_STATE': {
        const info = data.info as {
          playing: boolean;
          currentTime: number;
          duration: number;
          ended: boolean;
        } | null;
        if (info && !this.waveOwnsBottomBar) {
          this.nativePlaying = info.playing;
          this.nativeKaraokeTime = info.currentTime;
          if (info.duration > 0) this.nativeKaraokeDuration = info.duration;
          this.syncBottomBar();
          void this.handleNativePlayState(info);
        }
        break;
      }
      case 'MEMORY_STATS':
        if (this.pendingMemoryResolver && data.stats) {
          const resolve = this.pendingMemoryResolver;
          this.pendingMemoryResolver = null;
          resolve(data.stats as MemoryStats);
        }
        break;
      case 'TRIM_RESULT':
        if (this.pendingTrimResolver) {
          const resolve = this.pendingTrimResolver;
          this.pendingTrimResolver = null;
          resolve(typeof data.trimmed === 'number' ? data.trimmed : 0);
        }
        break;
      default:
        break;
    }
  }

  private async handleRuntimeMessage(msg: RuntimeMessage): Promise<unknown> {
    if (msg.type === 'GET_SC_STATS') {
      const stats = await new Promise<MemoryStats>((resolve) => {
        const timer = window.setTimeout(() => {
          this.pendingMemoryResolver = null;
          resolve({ available: false, usedJSHeapSize: 0, totalJSHeapSize: 0, jsHeapSizeLimit: 0 });
        }, 1200);
        this.pendingMemoryResolver = (s) => {
          clearTimeout(timer);
          resolve(s);
        };
        this.postToMain({ type: 'GET_MEMORY' });
      });
      return stats;
    }

    if (msg.type === 'TRIM_SC_NOW') {
      const detachedCleaned = this.domOptimizer.cleanupDetached();
      const trimmedBuffers = await new Promise<number>((resolve) => {
        const timer = window.setTimeout(() => {
          this.pendingTrimResolver = null;
          resolve(0);
        }, 1500);
        this.pendingTrimResolver = (n) => {
          clearTimeout(timer);
          resolve(n);
        };
        this.postToMain({ type: 'TRIM_NOW' });
      });
      return { ok: true, trimmedBuffers, detachedCleaned };
    }

    if (msg.type === 'GET_WAVE_DASHBOARD') {
      return getWaveDashboardData();
    }

    if (msg.type === 'GET_LISTENING_STATS') {
      return getListeningStatsSummary();
    }

    if (msg.type === 'GET_OWNED_PLAYLISTS') {
      if (this.session.oauthToken && !this.session.currentUser && this.session.clientId) {
        const me = await fetchMe(this.session);
        if (me) this.session.currentUser = me;
      }
      return fetchOwnedPlaylists(this.session);
    }

    if (msg.type === 'UNMUTE_ARTIST') {
      await unmuteArtist(msg.artistId);
      return { ok: true };
    }

    if (msg.type === 'UNBAN_TRACK') {
      await unbanTrack(msg.trackId);
      return { ok: true };
    }

    if (msg.type === 'NAVIGATE_SC') {
      try {
        history.pushState({}, '', msg.path);
        window.dispatchEvent(new PopStateEvent('popstate'));
        this.syncMounts();
      } catch {
        location.href = msg.path;
      }
      return { ok: true };
    }

    if (msg.type === 'RESET_WAVE') {
      await resetAllWaveData({ preserveBaseline: true });
      clearArtworkMemoryCache();
      this.sessionContext = createEmptySessionContext();
      this.lastSkippedGenre = '';
      this.consecutiveGenreSkips = 0;
      this.hotCache.clear();
      this.historyTab.invalidateMixes();
      this.queue = [];
      this.recentPlayed = [];
      this.sessionHistoryList = [];
      this.historyCursor = -1;
      this.currentStream = null;
      this.filters = { ...DEFAULT_WAVE_FILTERS };
      this.coldStartDone = false;
      this.currentLiked = false;
      await this.maybeSeedColdStart(true);
      this.showStatus('Волна сброшена — лайки, плейлисты и репосты сохранены', 4000);
      this.renderWave();
      await this.rebuildQueue();
      return { ok: true };
    }

    return null;
  }

  private async maybeSeedColdStart(forceRefresh = false): Promise<void> {
    if (!forceRefresh && this.coldStartDone) return;
    if (this.seedingPromise) {
      await this.seedingPromise;
      if (!forceRefresh) return;
    }

    const run = async () => {
      if (!this.session.clientId) return;

      if (this.session.oauthToken && !this.session.currentUser) {
        const me = await fetchMe(this.session);
        if (me) this.session.currentUser = me;
      }

      const existingBaseline = await getTasteBaseline();
      if (existingBaseline && existingBaseline.seedTrackIds.length > 0) {
        this.baselineSeedIds = existingBaseline.seedTrackIds;
      }

      const alreadySeeded = await getSetting<boolean>('cold_start_seeded', false);
      const baselineFresh =
        existingBaseline &&
        existingBaseline.hasReposts &&
        Date.now() - existingBaseline.updatedAt < 24 * 60 * 60 * 1000;

      if (!forceRefresh && alreadySeeded && baselineFresh) {
        this.coldStartDone = true;
        return;
      }

      if (!this.session.currentUser || !this.session.oauthToken) return;

      const taste = await fetchUserTasteTracks(this.session);
      if (taste.allTracks.length === 0) {
        if (existingBaseline) this.coldStartDone = true;
        return;
      }

      const delta = scoreColdStart();
      const artistMap = new Map<string, { label: string; weight: number }>();
      const genreMap = new Map<string, { label: string; weight: number }>();
      const tagMap = new Map<string, { label: string; weight: number }>();

      const addCap = (
        map: Map<string, { label: string; weight: number }>,
        key: string,
        label: string,
        amount: number,
        cap: number,
      ) => {
        const prev = map.get(key);
        const nextW = Math.min(cap, Math.round(((prev?.weight ?? 0) + amount) * 100) / 100);
        map.set(key, { label: prev?.label || label, weight: nextW });
      };

      const likedSet = new Set(taste.likedTrackIds);
      const repostedSet = new Set(taste.repostedTracks.map((t) => t.id));
      for (const track of taste.allTracks) {
        const mult = likedSet.has(track.id) ? 1.0 : repostedSet.has(track.id) ? 0.9 : 0.85;
        const genre = normalizeGenre(track.genre, track.tag_list);
        addCap(
          artistMap,
          String(track.user_id),
          track.user?.username ?? '',
          delta.artistDelta * mult,
          4.0,
        );
        if (genre && isDisplayableGenre(genre)) {
          addCap(genreMap, genre, genre, delta.genreTagDelta * mult, 5.0);
        }
        for (const tag of parseTrackTags(track.tag_list).slice(0, 3)) {
          addCap(tagMap, tag, tag, delta.genreTagDelta * mult, 3.5);
        }
      }

      const baseline: TasteBaseline = {
        updatedAt: Date.now(),
        hasReposts: true,
        likedTrackIds: taste.likedTrackIds,
        seedTrackIds: taste.seedTrackIds,
        artists: [...artistMap.entries()].map(([key, v]) => ({ key, label: v.label, weight: v.weight })),
        genres: [...genreMap.entries()].map(([key, v]) => ({ key, label: v.label, weight: v.weight })),
        tags: [...tagMap.entries()].map(([key, v]) => ({ key, label: v.label, weight: v.weight })),
      };

      this.baselineSeedIds = baseline.seedTrackIds;
      // When upgrading from an older version that already seeded weights, save baseline without doubling live weights.
      const replaceWeights = forceRefresh || !alreadySeeded;
      await applyTasteBaseline(baseline, replaceWeights);
      this.coldStartDone = true;
    };

    const p = run().finally(() => {
      if (this.seedingPromise === p) this.seedingPromise = null;
    });
    this.seedingPromise = p;
    await p;
  }

  private pickSample<T>(items: T[], count: number): T[] {
    if (items.length <= count) return [...items];
    const pool = [...items];
    const out: T[] = [];
    while (out.length < count && pool.length > 0) {
      const idx = Math.floor(Math.random() * pool.length);
      out.push(pool.splice(idx, 1)[0]);
    }
    return out;
  }

  private async fetchCandidates(isBackground = false): Promise<ScTrack[]> {
    let signal: AbortSignal;
    if (isBackground) {
      this.bgRefillAbort?.abort();
      this.bgRefillAbort = new AbortController();
      signal = this.bgRefillAbort.signal;
    } else {
      signal = this.ensurePlayer().getCurrentAbortSignal();
    }
    const candidates: ScTrack[] = [];

    // Ensure client_id is available (passively captured from SC)
    if (!this.session.clientId) {
      this.postToMain({ type: 'PING_SESSION' });
      return [];
    }

    // Ensure baseline tastes from likes & playlists are loaded before picking seeds
    if (!this.coldStartDone) {
      await this.maybeSeedColdStart(false);
    }

    const state = await loadScoringState();
    if (this.baselineSeedIds.length === 0) {
      const saved = await getTasteBaseline();
      if (saved?.seedTrackIds?.length) this.baselineSeedIds = saved.seedTrackIds;
    }

    const tasks: Promise<ScTrack[]>[] = [];
    const relatedTasks: Promise<ScTrack[]>[] = [];

    // Priority source: 2-hop /related discovery seeds (recent fresh tracks + diverse likes/playlists)
    const allSeedIds = [
      ...new Set<number>([...this.baselineSeedIds, ...state.likedTrackIds]),
    ];
    const chosenSeeds: number[] = [];
    if (this.currentTrack && !this.sessionContext.skippedArtists.has(this.currentTrack.user_id)) {
      chosenSeeds.push(this.currentTrack.id);
    }
    // 2-hop seeds from tracks that actually resonated in this session (explores new neighborhoods!)
    for (const deepId of this.pickSample(this.sessionContext.deepSeedTrackIds, 2)) {
      if (!chosenSeeds.includes(deepId)) chosenSeeds.push(deepId);
    }
    const seedBudget = this.filters.mood === 'favorite' ? 6 : 6;
    for (const id of this.pickSample(
      allSeedIds.filter((id) => !chosenSeeds.includes(id)),
      Math.max(0, seedBudget - chosenSeeds.length),
    )) {
      chosenSeeds.push(id);
    }
    for (const seedId of chosenSeeds) {
      relatedTasks.push(fetchRelatedTracks(seedId, this.session, 30, signal));
    }

    // Direct liked tracks boost in 'favorite' mode
    if (this.filters.mood === 'favorite' && this.session.oauthToken) {
      tasks.push(fetchUserLikes(this.session, 50, signal));
    }

    // Top positive taste genres from likes/playlists/history
    const topTasteGenres = [...state.genreWeights.entries()]
      .filter(([g, w]) => w > 0 && isDisplayableGenre(g))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([g]) => g);

    // Randomize offsets so every queue rebuild pulls fresh cuts instead of the exact same Top-30 forced hits!
    const pickOffset = (choices: number[]) => choices[Math.floor(Math.random() * choices.length)];
    const isDefaultDiscovery = this.filters.mood === 'default' || this.filters.mood === 'unfamiliar';
    const trendingOffsets = [0, 25, 50, 75, 100];
    const topOffsets = isDefaultDiscovery ? [25, 50, 80, 120] : [0, 20, 40];

    if (this.filters.genres.length > 0) {
      for (const g of this.filters.genres.slice(0, 4)) {
        tasks.push(fetchCharts(this.session, g, 'trending', 25, signal, pickOffset(trendingOffsets)));
        if (!isDefaultDiscovery || Math.random() < 0.4) {
          tasks.push(fetchCharts(this.session, g, 'top', 20, signal, pickOffset(topOffsets)));
        }
      }
    } else if (topTasteGenres.length > 0) {
      for (const g of this.pickSample(topTasteGenres, 3)) {
        tasks.push(fetchCharts(this.session, g, 'trending', 25, signal, pickOffset(trendingOffsets)));
        if (!isDefaultDiscovery || Math.random() < 0.35) {
          tasks.push(fetchCharts(this.session, g, 'top', 20, signal, pickOffset(topOffsets)));
        }
      }
    } else if (chosenSeeds.length === 0) {
      tasks.push(fetchCharts(this.session, undefined, 'trending', 35, signal, pickOffset(trendingOffsets)));
      tasks.push(fetchCharts(this.session, undefined, 'top', 25, signal, pickOffset(topOffsets)));
    }

    // Activity/language or fresh tag discovery supplement with randomized offset
    const searchGenre = this.filters.genres[0] ?? this.pickSample(topTasteGenres, 1)[0];
    const searchOffsets = [0, 20, 40, 60];
    if (this.filters.language === 'ru') {
      tasks.push(searchTracks('русский', this.session, 30, searchGenre, signal, pickOffset(searchOffsets)));
    } else if (this.filters.language === 'instrumental') {
      tasks.push(searchTracks('instrumental', this.session, 30, searchGenre, signal, pickOffset(searchOffsets)));
    } else if (this.filters.activity !== 'none') {
      const tag = ACTIVITY_PROFILE[this.filters.activity].tags[0];
      if (tag) {
        tasks.push(searchTracks(tag, this.session, 30, searchGenre, signal, pickOffset(searchOffsets)));
      }
    } else if (isDefaultDiscovery) {
      const topTags = [...state.tagWeights.entries()]
        .filter(([t, w]) => w > 0 && t.length >= 3)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([t]) => t);
      const discoveryTag = this.pickSample(topTags, 1)[0];
      if (discoveryTag) {
        tasks.push(searchTracks(discoveryTag, this.session, 25, undefined, signal, pickOffset(searchOffsets)));
      }
    }

    const [relatedResults, otherResults] = await Promise.all([
      Promise.all(relatedTasks),
      Promise.all(tasks),
    ]);
    for (const list of relatedResults) {
      for (const t of list) {
        this.sessionContext.relatedTrackIds.add(t.id);
      }
      candidates.push(...list);
    }
    for (const list of otherResults) candidates.push(...list);

    // Safety fallback only if taste seeds + trending yielded almost nothing
    if (candidates.length < 12 && this.filters.genres.length === 0) {
      const [fbTrend, fbTop] = await Promise.all([
        fetchCharts(this.session, undefined, 'trending', 35, signal, pickOffset(trendingOffsets)),
        fetchCharts(this.session, undefined, 'top', 25, signal, pickOffset(topOffsets)),
      ]);
      candidates.push(...fbTrend, ...fbTop);
    }

    return candidates;
  }

  private async rebuildQueue(isBackground = false): Promise<void> {
    const raw = await this.fetchCandidates(isBackground);
    if (raw.length === 0) return;
    const state = await loadScoringState();
    const recent = this.recentPlayed.slice(-12);
    this.queue = buildWaveQueue({
      candidates: raw,
      currentUserId: this.session.currentUser?.id ?? null,
      filters: this.filters,
      state,
      sessionContext: this.sessionContext,
      recentTracks: recent,
      queueSize: 25,
    });
    void this.preloadNextStream();
  }

  private async preloadNextStream(): Promise<void> {
    if (this.queue.length < 8 && !this.preloadingQueue) {
      this.preloadingQueue = true;
      void this.rebuildQueue(true).finally(() => {
        this.preloadingQueue = false;
      });
    }
    const next = this.queue[0];
    if (!next) return;
    if (this.hotCache.getPreloadedNext()?.track.id === next.id) return;
    const resolved = await resolveTrackStream(next, this.session);
    if (resolved) {
      this.hotCache.setPreloadedNext(resolved);
    }
  }

  private async applyTrackWeights(
    track: ScTrack,
    artistDelta: number,
    genreTagDelta: number,
    cooldownMs = 0,
    outcome?: 'finished' | 'engaged' | 'skip_early' | 'skip_mid' | 'skip_late' | 'dislike' | 'like',
    extra?: { liked?: boolean; disliked?: boolean },
  ): Promise<void> {
    const genre = normalizeGenre(track.genre, track.tag_list);
    if (artistDelta !== 0) {
      await addWeight('weights_artists', String(track.user_id), track.user?.username ?? '', artistDelta);
    }
    if (genreTagDelta !== 0) {
      if (genre) {
        await addWeight('weights_genres', genre, genre, genreTagDelta);
      }
      for (const tag of parseTrackTags(track.tag_list).slice(0, 5)) {
        await addWeight('weights_tags', tag, tag, genreTagDelta);
      }
    }

    const prev = await getTrackHistoryRecord(track.id);
    await upsertTrackHistory({
      trackId: track.id,
      artistId: track.user_id,
      genre,
      playedAt: Date.now(),
      cooldownUntil: cooldownMs > 0 ? Date.now() + cooldownMs : prev?.cooldownUntil ?? 0,
      lastOutcome: outcome ?? prev?.lastOutcome,
      liked: extra?.liked ?? prev?.liked,
      disliked: extra?.disliked ?? prev?.disliked,
    });
  }

  private async finalizeCurrentTrackScoring(): Promise<void> {
    if (!this.currentTrack || !this.player) return;
    const stats = this.player.getListenedStats();
    const delta = scorePlaybackEnd(stats.listenedSeconds, stats.durationSeconds);
    const genre = normalizeGenre(this.currentTrack.genre, this.currentTrack.tag_list);

    // Positive implicit signals (50%+ engaged / 80%+ full listen) ALWAYS train local taste;
    // short skips (<50%) give 0 permanent penalty, save a track-only 7d anti-repeat cooldown, and steer session mood!
    if (delta.artistDelta > 0 || delta.genreTagDelta > 0 || delta.cooldownMs > 0) {
      await this.applyTrackWeights(
        this.currentTrack,
        delta.artistDelta,
        delta.genreTagDelta,
        delta.cooldownMs,
        delta.outcome,
      );
      if (delta.outcome === 'finished' || delta.outcome === 'engaged') {
        this.consecutiveGenreSkips = 0;
        this.lastSkippedGenre = '';
        recordSessionFeedback(this.sessionContext, this.currentTrack, delta.outcome);
      }
    }
    if (!this.currentLiked && (delta.outcome === 'skip_early' || delta.outcome === 'skip_mid')) {
      recordSessionFeedback(this.sessionContext, this.currentTrack, delta.outcome);
      if (genre && genre === this.lastSkippedGenre) {
        this.consecutiveGenreSkips += 1;
      } else {
        this.lastSkippedGenre = genre;
        this.consecutiveGenreSkips = genre ? 1 : 0;
      }
      // Instant Yandex-style session pivot: after 2 consecutive skips of a genre, re-rank queue now
      if (this.consecutiveGenreSkips >= 2 && this.queue.length >= 2) {
        const state = await loadScoringState();
        this.queue = buildWaveQueue({
          candidates: this.queue,
          currentUserId: this.session.currentUser?.id ?? null,
          filters: this.filters,
          state,
          sessionContext: this.sessionContext,
          recentTracks: this.recentPlayed.slice(-12),
          queueSize: this.queue.length,
        });
        this.consecutiveGenreSkips = 0;
      }
    }

    await recordListenEvent({
      seconds: stats.listenedSeconds,
      artist: this.currentTrack.user?.username ?? '',
      genre,
      source: 'wave',
    });
  }

  private async handleSeekBack(deltaSeconds: number): Promise<void> {
    if (!this.currentTrack) return;
    const delta = scoreSeekBack(deltaSeconds, this.rewardedSeekOrReplay);
    if (delta.artistDelta === 0 && delta.genreTagDelta === 0) return;
    this.rewardedSeekOrReplay = true;
    await this.applyTrackWeights(this.currentTrack, delta.artistDelta, delta.genreTagDelta);
    recordSessionFeedback(this.sessionContext, this.currentTrack, 'replay');
  }

  private async handleTrackFinished(): Promise<void> {
    if (this.crossfadeInProgress || this.player?.isCrossfading()) {
      return;
    }
    const finished = this.currentTrack;
    const st = this.player?.getListenedStats();
    // Advance playback IMMEDIATELY — never block the end-of-track transition on IndexedDB writes!
    if (finished) {
      const dur = st?.durationSeconds || finished.duration / 1000 || 180;
      const fin = scorePlaybackEnd(dur, dur);
      this.consecutiveGenreSkips = 0;
      this.lastSkippedGenre = '';
      recordSessionFeedback(this.sessionContext, finished, 'finished');
      void this.applyTrackWeights(
        finished,
        fin.artistDelta,
        fin.genreTagDelta,
        fin.cooldownMs,
        fin.outcome,
      );
      void recordListenEvent({
        seconds: st?.listenedSeconds ?? finished.duration / 1000,
        artist: finished.user?.username ?? '',
        genre: normalizeGenre(finished.genre, finished.tag_list),
        source: 'wave',
      });
    }
    await this.playNext(true);
  }

  private async handleAutoCrossfade(remainingSeconds: number): Promise<void> {
    if (this.crossfadeInProgress || this.crossfadeSeconds < 2) return;
    this.crossfadeInProgress = true;
    const startSeq = this.navSeq;
    let handedOff = false;
    try {
      void this.finalizeCurrentTrackScoring();
      if (this.currentStream && this.historyCursor === -1) {
        this.hotCache.putPrevious(this.currentStream);
      }
      if (this.queue.length < 2) {
        await this.rebuildQueue(true);
      }
      if (startSeq !== this.navSeq || this.waveUserStopped || this.player?.isUserPaused()) return;
      let nextStream: ResolvedTrackStream | null = null;
      while (this.queue.length > 0 && !nextStream) {
        const candidate = this.queue.shift()!;
        const preloaded = this.hotCache.consumePreloadedNext(candidate.id);
        nextStream = preloaded ?? (await resolveTrackStream(candidate, this.session));
      }
      if (startSeq !== this.navSeq || this.waveUserStopped || this.player?.isUserPaused()) return;
      if (nextStream) {
        handedOff = true;
        await this.activateStream(nextStream, true, Math.min(this.crossfadeSeconds, remainingSeconds));
        void this.preloadNextStream();
      }
    } catch {
      handedOff = false;
    } finally {
      this.crossfadeInProgress = false;
      // Never leave «Моя волна» silently stopped if background crossfade aborted or stream was unavailable!
      if (
        !this.waveUserStopped &&
        !this.player?.isUserPaused() &&
        startSeq === this.navSeq &&
        (!handedOff || (this.player && !this.player.isCrossfading() && this.player.audio.ended))
      ) {
        void this.playNext(true);
      }
    }
  }

  private clearPlaybackRetry(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.retryAttempt = 0;
  }

  private schedulePlaybackRetry(): void {
    if (this.waveUserStopped || this.retryTimer !== null || this.retryAttempt >= 8) return;
    const delays = [1500, 3000, 5000, 8000];
    const delay = delays[Math.min(this.retryAttempt, delays.length - 1)];
    this.retryAttempt += 1;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      if (!this.waveUserStopped && !this.player?.isUserPaused() && !this.playing) {
        void this.playNext(true);
      }
    }, delay);
  }

  private async handleStreamStuck(
    reason: 'error' | 'stalled' | 'expired',
    savedTime: number,
  ): Promise<void> {
    if (this.waveUserStopped) return;
    const track = this.currentTrack;
    const mySeq = this.navSeq;
    const now = Date.now();
    const canRefreshSameTrack =
      Boolean(track) &&
      (this.freshRefreshTrackId !== track!.id ||
        (this.freshRefreshCount < 3 && now - this.lastFreshRefreshAt > 15_000));

    if (track && canRefreshSameTrack) {
      const prevSame = this.freshRefreshTrackId === track.id;
      this.freshRefreshTrackId = track.id;
      this.freshRefreshCount = prevSame ? this.freshRefreshCount + 1 : 1;
      this.lastFreshRefreshAt = now;
      const fresh =
        (await resolveTrackStream(track, this.session)) ??
        (await resolveTrackById(track.id, this.session));
      if (mySeq !== this.navSeq || this.waveUserStopped) return;
      if (fresh) {
        this.currentStream = fresh;
        const player = this.ensurePlayer();
        await player.loadStream(fresh, true, false, reason === 'expired' || reason === 'stalled' ? savedTime : 0);
        return;
      }
    }

    this.showStatus('Поток прервался. Переключаюсь на следующий трек…', 3000);
    await this.playNext(true);
  }

  private async activateStream(
    stream: ResolvedTrackStream,
    pushToHistory: boolean,
    fadeSeconds = 0,
  ): Promise<void> {
    this.waveUserStopped = false;
    const player = this.ensurePlayer();
    // Mutual pause native SC player only when taking over from native playback
    if (!this.waveOwnsBottomBar) {
      this.postToMain({ type: 'PAUSE_NATIVE' });
    }

    const commitUiState = async () => {
      if (this.freshRefreshTrackId !== stream.track.id) {
        this.freshRefreshTrackId = stream.track.id;
        this.freshRefreshCount = 0;
        this.lastFreshRefreshAt = 0;
      }
      this.sessionContext.sessionSeenTrackIds.add(stream.track.id);
      this.currentTrack = stream.track;
      this.currentStream = stream;
      this.waveOwnsBottomBar = true;
      this.rewardedSeekOrReplay = false;
      this.loading = false;

      if (pushToHistory) {
        const top = this.sessionHistoryList[0];
        const now = Date.now();
        if (!top || top.trackId !== stream.track.id || now - top.playedAt > 60_000) {
          const histItem: SessionHistoryItem = {
            trackId: stream.track.id,
            title: stream.track.title,
            artist: stream.track.user?.username ?? '',
            artistId: stream.track.user_id,
            artworkUrl: stream.track.artwork_url || '',
            permalinkUrl: stream.track.permalink_url,
            artistUrl: stream.track.user?.permalink_url ?? '',
            duration: stream.track.duration,
            playedAt: now,
            genre: normalizeGenre(stream.track.genre, stream.track.tag_list),
          };
          const evictedIds = await pushSessionHistory(histItem);
          if (evictedIds.length > 0) {
            notifyArtworkEvicted(evictedIds);
          }
          this.sessionHistoryList = [histItem, ...this.sessionHistoryList].slice(0, 200);
          this.historyTab.sync(this.sessionHistoryList, this.theme, this.siteFontFamily, this.oledEnabled, this.liquidGlassConfig.intensity > 0);
        }
      }

      const hist = await getTrackHistoryRecord(stream.track.id);
      this.currentLiked = Boolean(hist?.liked);
      this.recentPlayed.push({
        artistId: stream.track.user_id,
        genre: normalizeGenre(stream.track.genre),
        trackId: stream.track.id,
      });
      if (this.recentPlayed.length > 20) this.recentPlayed.shift();

      this.renderWave();
      void this.loadWaveLyrics(stream.track);
      void extractArtworkPalette(
        stream.track.artwork_url ||
          getMemoryCachedArtwork(stream.track.id)?.dataUrl ||
          stream.track.user?.avatar_url ||
          '',
      ).then((pal) => {
        if (this.currentTrack?.id === stream.track.id) {
          this.currentPalette = pal;
          this.syncAutoAtmosphere();
          this.applyEffectiveAccent();
          this.renderWave();
        }
      });
    };

    if (fadeSeconds > 0.1 && !player.audio.paused) {
      await player.crossfadeToStream(stream, fadeSeconds, () => {
        void commitUiState();
      });
    } else {
      // Fire loadStream immediately without blocking audio start on IndexedDB history writes
      const uiPromise = commitUiState();
      await player.loadStream(stream, true);
      await uiPromise;
    }
  }

  private async handleTogglePlay(): Promise<void> {
    if (!this.currentTrack) {
      this.waveUserStopped = false;
      this.clearPlaybackRetry();
      this.ensurePlayer().unlockStandbyDeck();
      await this.playNext(true);
      return;
    }
    const player = this.ensurePlayer();
    if (this.playing) {
      this.waveUserStopped = true;
      this.clearPlaybackRetry();
      player.pause();
    } else {
      this.waveUserStopped = false;
      this.clearPlaybackRetry();
      player.unlockStandbyDeck();
      // Mutual pause native SC player only when taking over from native playback
      const wasOwning = this.waveOwnsBottomBar;
      this.waveOwnsBottomBar = true;
      if (!wasOwning) {
        this.postToMain({ type: 'PAUSE_NATIVE' });
      }
      // Reward replay if restarted near the end (disabled in taste-only mode)
      const st = player.getListenedStats();
      if (
        st.durationSeconds > 0 &&
        player.audio.currentTime < 2 &&
        st.maxTime > st.durationSeconds * 0.8
      ) {
        const d = scoreReplay(this.rewardedSeekOrReplay);
        if (d.artistDelta > 0) {
          this.rewardedSeekOrReplay = true;
          await this.applyTrackWeights(this.currentTrack, d.artistDelta, d.genreTagDelta);
        }
      }
      await player.play();
    }
  }

  private async playNext(fromEnd: boolean): Promise<void> {
    if (!fromEnd) {
      this.waveUserStopped = false;
      this.clearPlaybackRetry();
    }
    const mySeq = ++this.navSeq;
    this.crossfadeInProgress = false;

    // Fire-and-forget scoring so manual Next feels instantaneous!
    if (!fromEnd && this.currentTrack) {
      void this.finalizeCurrentTrackScoring();
    }

    // Store current stream in hot 3-slot LRU before moving forward (zero extra network calls)
    if (this.currentStream && this.historyCursor === -1) {
      this.hotCache.putPrevious(this.currentStream);
    }

    // If stepping forward inside session history
    if (this.historyCursor > 0) {
      const targetIdx = this.historyCursor - 1;
      const target = this.sessionHistoryList[targetIdx];
      if (target) {
        this.historyCursor = targetIdx;
        this.loading = true;
        this.renderWave();
        const resolved = await this.hotCache.resolveHistoryItem(target);
        if (mySeq !== this.navSeq) return;
        if (resolved) {
          await this.activateStream(resolved, false);
          return;
        }
      }
    }
    this.historyCursor = -1;

    // Show immediate loading feedback on the very first click
    this.loading = true;
    this.renderWave();

    if (this.queue.length < 2) {
      await this.rebuildQueue();
      if (mySeq !== this.navSeq) return;
    }

    if (this.queue.length === 0) {
      this.loading = false;
      this.showStatus('Ожидание сессии SoundCloud… Повторю попытку', 3800);
      this.schedulePlaybackRetry();
      return;
    }

    let nextStream: ResolvedTrackStream | null = null;
    let attempts = 0;
    while (this.queue.length > 0 && !nextStream && attempts < 4) {
      if (mySeq !== this.navSeq) return;
      attempts += 1;
      const candidate = this.queue.shift()!;
      const preloaded = this.hotCache.consumePreloadedNext(candidate.id);
      if (preloaded) {
        nextStream = preloaded;
      } else {
        // Optimistically display candidate title while stream URL resolves
        this.currentTrack = candidate;
        this.renderWave();
        nextStream = await resolveTrackStream(candidate, this.session);
      }
    }

    if (mySeq !== this.navSeq) return;
    if (!nextStream) {
      this.loading = false;
      this.showStatus('Не удалось получить поток — обновляю очередь…', 3000);
      await this.rebuildQueue();
      this.schedulePlaybackRetry();
      return;
    }

    // Instant crisp switch on manual Next (never stall for up to 4.5s on a crossfade pre-buffer!)
    await this.activateStream(nextStream, true, 0);
    void this.preloadNextStream();
  }

  private async playPrevious(): Promise<void> {
    const now = Date.now();
    const isDoubleClick = now - this.lastPrevClickAt < 2500;
    this.lastPrevClickAt = now;

    // Only restart current song if playing > 8s AND it wasn't just clicked (so 1 click back works fast!)
    if (!isDoubleClick && this.player && this.player.audio.currentTime > 8) {
      this.player.seekTo(0);
      const d = scoreReplay(this.rewardedSeekOrReplay);
      if (d.artistDelta > 0 && this.currentTrack) {
        this.rewardedSeekOrReplay = true;
        void this.applyTrackWeights(this.currentTrack, d.artistDelta, d.genreTagDelta);
        recordSessionFeedback(this.sessionContext, this.currentTrack, 'replay');
      }
      return;
    }

    const mySeq = ++this.navSeq;
    this.crossfadeInProgress = false;

    // Skip index 0 when it is the currently playing track!
    let nextIdx = this.historyCursor < 0 ? 0 : this.historyCursor + 1;
    while (
      nextIdx < this.sessionHistoryList.length &&
      this.currentTrack &&
      this.sessionHistoryList[nextIdx].trackId === this.currentTrack.id
    ) {
      nextIdx += 1;
    }

    const item = this.sessionHistoryList[nextIdx];
    if (!item) return;

    this.historyCursor = nextIdx;
    this.loading = true;
    this.renderWave();

    const resolved = await this.hotCache.resolveHistoryItem(item);
    if (mySeq !== this.navSeq) return;
    if (!resolved) {
      this.loading = false;
      this.showStatus('Не удалось загрузить трек из истории');
      return;
    }

    await this.activateStream(resolved, false);
  }

  private async handleToggleLike(): Promise<void> {
    if (!this.currentTrack) return;
    const nextLiked = !this.currentLiked;
    this.currentLiked = nextLiked;
    this.renderWave();

    if (!this.tasteOnlyMode) {
      const remote = await setTrackLikeRemote(this.currentTrack.id, nextLiked, this.session);
      if (remote.needsAuth) {
        this.currentLiked = !nextLiked;
        this.renderWave();
        this.showStatus('Войдите в SoundCloud, чтобы синхронизировать лайки', 3500);
        return;
      }
    }

    const delta = nextLiked ? scoreLike() : scoreUnlike();
    await this.applyTrackWeights(
      this.currentTrack,
      delta.artistDelta,
      delta.genreTagDelta,
      0,
      delta.outcome,
      { liked: nextLiked },
    );
    if (nextLiked) {
      this.consecutiveGenreSkips = 0;
      this.lastSkippedGenre = '';
      recordSessionFeedback(this.sessionContext, this.currentTrack, 'like');
    }
    if (this.tasteOnlyMode) {
      this.showStatus(
        nextLiked
          ? 'Нравится учтено для волны (без лайка в SC)'
          : 'Оценка снята',
        2400,
      );
    } else {
      this.showStatus(nextLiked ? 'Лайк добавлен (+5 артист, +3 жанр)' : 'Лайк снят', 2400);
    }
  }

  private async handleAddToPlaylist(): Promise<void> {
    if (!this.currentTrack) return;
    if (!this.defaultPlaylistId) {
      this.showStatus('Выберите плейлист по умолчанию в popup ouWave', 3200);
      return;
    }
    const track = this.currentTrack;
    const res = await addTrackToPlaylistRemote(this.defaultPlaylistId, track.id, this.session);
    if (res.needsAuth) {
      this.showStatus('Войдите в SoundCloud, чтобы добавлять треки в плейлист', 3200);
      return;
    }
    if (!res.ok) {
      this.showStatus('Не удалось добавить трек в плейлист', 3000);
      return;
    }
    this.addedPlaylistTrackId = track.id;
    this.renderWave();
    if (this.addedPlaylistTimer !== null) clearTimeout(this.addedPlaylistTimer);
    this.addedPlaylistTimer = window.setTimeout(() => {
      this.addedPlaylistTrackId = null;
      this.renderWave();
    }, 2400);
    if (!res.alreadyExists) {
      const addDelta = scoreAddToPlaylist();
      await this.applyTrackWeights(
        track,
        addDelta.artistDelta,
        addDelta.genreTagDelta,
        0,
        addDelta.outcome,
      );
      recordSessionFeedback(this.sessionContext, track, 'like');
    }
    const label = this.defaultPlaylistTitle ? `«${this.defaultPlaylistTitle}»` : 'плейлист';
    this.showStatus(res.alreadyExists ? `Уже в ${label}` : `Добавлено в ${label}`, 2600);
  }

  private async handleDislike(): Promise<void> {
    if (!this.currentTrack) return;
    const track = this.currentTrack;
    const delta = scoreDislike();

    await this.applyTrackWeights(track, delta.artistDelta, delta.genreTagDelta, 0, 'dislike', {
      disliked: true,
    });
    await banTrack({
      trackId: track.id,
      title: track.title,
      artist: track.user?.username ?? '',
      artistId: track.user_id,
      bannedAt: Date.now(),
    });
    recordSessionFeedback(this.sessionContext, track, 'dislike');
    const muteRes = await recordArtistDislike(track.user_id, track.user?.username ?? '', 3);

    this.showStatus(
      muteRes.muted
        ? `Артист «${muteRes.name}» замьючен (3 дизлайка)`
        : 'Трек скрыт из волны',
      3000,
    );
    await this.playNext(true);
  }

  private async handleChangeFilters(next: WaveFilters): Promise<void> {
    this.filters = next;
    // Reset temporary session skip bias when user changes mood/genre/activity
    this.sessionContext = createEmptySessionContext();
    this.lastSkippedGenre = '';
    this.consecutiveGenreSkips = 0;
    await saveWaveFilters(next);
    this.renderWave();
    // Rebuild queue on the fly WITHOUT interrupting current track!
    void this.rebuildQueue();
    this.showStatus('Очередь обновлена', 1800);
  }

  private handleEqChange = async (next: EqualizerSettings): Promise<void> => {
    this.eqSettings = next;
    this.player?.updateEqSettings(next);
    this.postToMain({ type: 'SET_EQ_SETTINGS', settings: next });
    this.renderEq();
    await setEqualizerSettings(next);
  };

  private applyHostFont(host: HTMLElement): void {
    const fresh = detectSiteFontFamily();
    if (fresh) this.siteFontFamily = fresh;
    host.style.setProperty('--ow-font', this.siteFontFamily);
  }

  private mountWave(): void {
    try {
      const content = document.querySelector('#content');
      if (!content) return;

      // .l-fluid-fixed is nested inside an unnamed wrapper <div> inside #content on live SC!
      // Always insert into anchor.parentElement so insertBefore never throws NotFoundError.
      const fluid = content.querySelector('.l-fluid-fixed');
      const anchor = fluid ?? content.firstElementChild;
      const parent = anchor?.parentElement ?? content;

      if (!this.waveHost) {
        const host = document.createElement('div');
        host.id = WAVE_HOST_ID;
        const shadow = host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = waveCss;
        shadow.appendChild(style);
        const mount = document.createElement('div');
        shadow.appendChild(mount);
        this.waveHost = host;
        this.waveMountRoot = mount;
      }

      this.applyHostFont(this.waveHost);

      if (
        this.waveHost.parentElement !== parent ||
        (anchor && anchor.parentElement === parent && this.waveHost.nextElementSibling !== anchor)
      ) {
        if (anchor && anchor.parentElement === parent) {
          parent.insertBefore(this.waveHost, anchor);
        } else {
          parent.prepend(this.waveHost);
        }
      }
      this.renderWave();
    } catch {
      // Never let mount errors halt SPA observer or EQ widget
    }
  }

  private unmountWave(): void {
    if (this.waveHost?.isConnected) {
      this.waveHost.remove();
    }
  }

  private findVisibleSettingsContainer(): Element | null {
    const selectors = [
      '#content .l-settings',
      '#content .settings',
      '#content .l-fluid-fixed > .l-main',
      '#content .tabs__content',
      '#content',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height >= 0) {
        // Prefer prepending before settings card/tabs if inside #content
        return el;
      }
    }
    return document.querySelector('#content');
  }

  private mountEq(): void {
    try {
      const container = this.findVisibleSettingsContainer();
      if (!container) return;

      if (!this.eqHost) {
        const host = document.createElement('div');
        host.id = EQ_HOST_ID;
        const shadow = host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = eqCss;
        shadow.appendChild(style);
        const mount = document.createElement('div');
        shadow.appendChild(mount);
        this.eqHost = host;
        this.eqMountRoot = mount;
      }

      this.applyHostFont(this.eqHost);

      if (this.eqHost.parentElement !== container || container.firstElementChild !== this.eqHost) {
        container.prepend(this.eqHost);
      }
      this.renderEq();
    } catch {
      // Never let EQ mount errors halt SPA observer
    }
  }

  private unmountEq(): void {
    if (this.eqHost?.isConnected) {
      this.eqHost.remove();
    }
  }

  private async loadWaveLyrics(track: ScTrack): Promise<void> {
    this.waveLyricsTrackId = track.id;
    this.waveLyrics = null;
    this.renderWave();

    const found = await fetchLrclibLyrics(
      track.title,
      track.user?.username,
      track.duration > 0 ? track.duration / 1000 : undefined,
    );
    if (this.waveLyricsTrackId !== track.id) return;
    this.waveLyrics = found;
    if (this.karaokeOpen && this.karaokeTarget?.source === 'wave') {
      this.karaokeTarget = {
        ...this.karaokeTarget,
        title: track.title,
        artist: track.user?.username ?? '',
        artworkUrl: track.artwork_url || track.user?.avatar_url || '',
        accentColor: this.currentPalette.primary,
        lyrics: found,
        loading: false,
      };
      this.renderKaraoke();
    }
    this.renderWave();
  }

  private async probeTrackPageLyrics(): Promise<void> {
    // Skip when viewing the currently playing Wave track (waveLyrics handles it)
    if (this.waveOwnsBottomBar && this.trackPageSync.isViewingTrack(this.currentTrack)) {
      this.trackPageSync.syncTrackPageLyricsButton(Boolean(this.waveLyrics));
      return;
    }

    const meta = readTrackPageMeta();
    if (!meta) {
      this.pageLyricsKey = '';
      this.pageLyrics = null;
      this.trackPageSync.syncTrackPageLyricsButton(false);
      return;
    }

    const key = `${location.pathname}|${meta.artist}|${meta.title}`;
    if (key === this.pageLyricsKey) {
      this.trackPageSync.syncTrackPageLyricsButton(Boolean(this.pageLyrics));
      return;
    }

    this.pageLyricsKey = key;
    this.pageLyrics = null;
    this.trackPageSync.syncTrackPageLyricsButton(false);

    const found = await fetchLrclibLyrics(meta.title, meta.artist);
    if (this.pageLyricsKey !== key) return;
    this.pageLyrics = found;
    this.trackPageSync.syncTrackPageLyricsButton(Boolean(found));
    if (!this.waveOwnsBottomBar) {
      this.trackPageSync.syncBottomLyricsButton(Boolean(found || this.bottomNativeLyrics));
    }
  }

  private async probeBottomPlayerLyrics(): Promise<void> {
    if (this.waveOwnsBottomBar) {
      this.trackPageSync.syncBottomLyricsButton(Boolean(this.waveLyrics));
      return;
    }

    const meta = readBottomPlayerMeta();
    if (!meta) {
      this.bottomNativeLyricsKey = '';
      this.bottomNativeLyrics = null;
      this.trackPageSync.syncBottomLyricsButton(false);
      return;
    }

    const key = `${meta.artist}|${meta.title}`;
    if (key === this.bottomNativeLyricsKey) {
      this.trackPageSync.syncBottomLyricsButton(Boolean(this.bottomNativeLyrics));
      return;
    }

    this.bottomNativeLyricsKey = key;
    this.bottomNativeLyrics = null;
    this.trackPageSync.syncBottomLyricsButton(false);

    const audioDur = this.nativeKaraokeDuration;
    const found = await fetchLrclibLyrics(
      meta.title,
      meta.artist,
      Number.isFinite(audioDur) && audioDur > 10 ? audioDur : undefined,
    );
    if (this.bottomNativeLyricsKey !== key) return;
    this.bottomNativeLyrics = found;
    if (!this.waveOwnsBottomBar) {
      this.trackPageSync.syncBottomLyricsButton(Boolean(found));
    }
  }

  private readBottomTimelineSeconds(): number {
    const el = document.querySelector<HTMLElement>(
      '.playControls .playbackTimeline:not(.ouwave-timeline) .playbackTimeline__timePassed',
    );
    const txt = (el?.querySelector('span:last-child')?.textContent ?? el?.textContent ?? '').trim();
    const m = txt.match(/(\d+):(\d{2})(?::(\d{2}))?/);
    if (!m) return 0;
    if (m[3]) {
      return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    }
    return Number(m[1]) * 60 + Number(m[2]);
  }

  private pollNativeTime(): void {
    // Request exact sub-second currentTime from SoundCloud's detached `new Audio()` in MAIN world!
    this.postToMain({ type: 'GET_NATIVE_TIME' });
    // Immediate fallback from SC timeline text only if MAIN world hasn't reported yet
    const domSec = this.readBottomTimelineSeconds();
    if (domSec > 0 && Math.abs(this.nativeKaraokeTime - domSec) > 1.5) {
      this.nativeKaraokeTime = domSec;
      if (this.karaokeOpen && this.karaokeTarget?.source === 'native') {
        this.renderKaraoke();
      }
    }
  }

  private rememberSeenTrack(track: ScTrack): void {
    if (this.knownTracksById.size > 150) {
      const oldestId = this.knownTracksById.keys().next().value;
      if (oldestId !== undefined) this.knownTracksById.delete(oldestId);
    }
    this.knownTracksById.set(track.id, track);

    const k = `${(track.user?.username ?? '').trim().toLowerCase()}|${track.title.trim().toLowerCase()}`;
    if (k !== '|') {
      if (this.knownTracksByKey.size > 150) {
        const oldestKey = this.knownTracksByKey.keys().next().value;
        if (oldestKey !== undefined) this.knownTracksByKey.delete(oldestKey);
      }
      this.knownTracksByKey.set(k, track);
    }
  }

  private async handleNativeLike(trackId: number, liked: boolean): Promise<void> {
    if (this.currentTrack?.id === trackId && this.waveOwnsBottomBar) return; // already scored
    let track = this.knownTracksById.get(trackId) ?? null;
    if (!track) {
      track = await fetchTrackById(trackId, this.session);
      if (track) this.rememberSeenTrack(track);
    }
    if (!track) return;
    if (this.tasteOnlyMode) return;
    const delta = liked ? scoreLike() : scoreUnlike();
    // Passive non-Wave likes carry 0.5x weight so active Wave listening stays dominant
    await this.applyTrackWeights(
      track,
      delta.artistDelta * 0.5,
      delta.genreTagDelta * 0.5,
      0,
      delta.outcome,
      { liked },
    );
  }

  private async finalizeNativeLearnTrack(): Promise<void> {
    if (!this.nativeLearnTrack || this.nativeLearnFinalized) return;
    if (this.nativeLearnListened < 3) return; // ignore brief transient buffers
    this.nativeLearnFinalized = true;
    const delta = scorePlaybackEnd(this.nativeLearnListened, this.nativeLearnDuration || 180);
    if (delta.artistDelta > 0 || delta.genreTagDelta > 0 || delta.cooldownMs > 0) {
      // Passive non-Wave positive listens carry 0.5x weight; short listens never subtract
      await this.applyTrackWeights(
        this.nativeLearnTrack,
        delta.artistDelta * 0.5,
        delta.genreTagDelta * 0.5,
        delta.cooldownMs,
        delta.outcome,
      );
    }
    await recordListenEvent({
      seconds: this.nativeLearnListened,
      artist: this.nativeLearnTrack.user?.username ?? '',
      genre: normalizeGenre(this.nativeLearnTrack.genre, this.nativeLearnTrack.tag_list),
      source: 'native',
    });
  }

  private async handleNativePlayState(info: {
    playing: boolean;
    currentTime: number;
    duration: number;
    ended: boolean;
  }): Promise<void> {
    const meta = readBottomPlayerMeta();
    if (!meta) return;
    const key = `${meta.artist.trim().toLowerCase()}|${meta.title.trim().toLowerCase()}`;

    if (key !== this.nativeLearnKey) {
      // Previous native track ended/switched -> commit its learned weights!
      await this.finalizeNativeLearnTrack();
      this.nativeLearnKey = key;
      this.nativeLearnListened = 0;
      this.nativeLearnDuration = info.duration > 0 ? info.duration : 0;
      this.nativeLearnLastTick = info.playing ? info.currentTime : null;
      this.nativeLearnFinalized = false;

      let matched = this.knownTracksByKey.get(key) ?? null;
      if (!matched) {
        // Fallback: match by track title alone if artist string differed (e.g. reupload)
        for (const candidate of this.knownTracksById.values()) {
          if (candidate.title.trim().toLowerCase() === meta.title.trim().toLowerCase()) {
            matched = candidate;
            break;
          }
        }
      }
      this.nativeLearnTrack = matched;
    }

    if (info.duration > 0) this.nativeLearnDuration = info.duration;

    if (info.playing && this.nativeLearnLastTick !== null) {
      const dt = info.currentTime - this.nativeLearnLastTick;
      if (dt > 0 && dt < 4) this.nativeLearnListened += dt;
    }
    this.nativeLearnLastTick = info.playing ? info.currentTime : null;

    if (info.ended) {
      await this.finalizeNativeLearnTrack();
    }
  }

  private stopNativeKaraokeTimer(): void {
    if (this.nativeTimeTimer !== null) {
      clearInterval(this.nativeTimeTimer);
      this.nativeTimeTimer = null;
    }
  }

  private async openLyricsFromContext(): Promise<void> {
    this.stopNativeKaraokeTimer();

    if (this.waveOwnsBottomBar && this.currentTrack) {
      this.karaokeTarget = {
        title: this.currentTrack.title,
        artist: this.currentTrack.user?.username ?? '',
        artworkUrl: upgradeArtworkUrl(
          this.currentTrack.artwork_url || this.currentTrack.user?.avatar_url,
          't200x200',
        ),
        accentColor: this.currentPalette.primary,
        lyrics: this.waveLyrics,
        loading: !this.waveLyrics && this.waveLyricsTrackId === this.currentTrack.id,
        source: 'wave',
      };
      this.karaokeOpen = true;
      this.mountKaraoke();
      this.renderKaraoke();
      if (!this.waveLyrics) {
        await this.loadWaveLyrics(this.currentTrack);
      }
      return;
    }

    const pageMeta = readTrackPageMeta();
    const bottomMeta = readBottomPlayerMeta();
    const usePage = Boolean(pageMeta && this.pageLyrics);
    const title = usePage ? pageMeta!.title : bottomMeta?.title || pageMeta?.title || '';
    const artist = usePage ? pageMeta!.artist : bottomMeta?.artist || pageMeta?.artist || '';
    const knownKey = `${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
    const knownTrackObj = this.knownTracksByKey.get(knownKey);
    const knownArt = knownTrackObj?.artwork_url || knownTrackObj?.user?.avatar_url || '';
    const artworkUrl =
      (usePage ? readTrackPageArtwork() : '') ||
      bottomMeta?.artworkUrl ||
      readTrackPageArtwork() ||
      knownArt ||
      '';
    const cachedLyrics = usePage ? this.pageLyrics : this.bottomNativeLyrics ?? this.pageLyrics;
    if (!title) return;

    this.karaokeTarget = {
      title,
      artist,
      artworkUrl,
      accentColor: '#ff5500',
      lyrics: cachedLyrics,
      loading: !cachedLyrics,
      source: 'native',
    };
    this.karaokeOpen = true;
    this.pollNativeTime();
    this.mountKaraoke();
    this.renderKaraoke();

    this.nativeTimeTimer = window.setInterval(() => {
      if (!this.karaokeOpen || this.karaokeTarget?.source !== 'native') {
        this.stopNativeKaraokeTimer();
        return;
      }
      this.pollNativeTime();
    }, 75);

    if (!cachedLyrics) {
      const audioDur = this.nativeKaraokeDuration;
      const found = await fetchLrclibLyrics(
        title,
        artist,
        Number.isFinite(audioDur) && audioDur > 10 ? audioDur : undefined,
      );
      if (usePage) this.pageLyrics = found;
      else this.bottomNativeLyrics = found;
      if (this.karaokeTarget?.source === 'native') {
        this.karaokeTarget = { ...this.karaokeTarget, lyrics: found, loading: false };
        this.renderKaraoke();
      }
    }
  }

  private mountKaraoke(): void {
    if (!this.karaokeHost) {
      const host = document.createElement('div');
      host.id = KARAOKE_HOST_ID;
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = karaokeCss;
      shadow.appendChild(style);
      const mount = document.createElement('div');
      shadow.appendChild(mount);
      this.karaokeHost = host;
      this.karaokeMountRoot = mount;
    }
    this.applyHostFont(this.karaokeHost);
    if (!this.karaokeHost.isConnected) {
      (document.body ?? document.documentElement).appendChild(this.karaokeHost);
    }
  }

  private startPipTicker(): void {
    if (this.pipTickTimer !== null) return;
    this.pipTickTimer = window.setInterval(() => {
      if (!this.pipPlayer.isOpen()) {
        this.stopPipTicker();
        return;
      }
      this.pipPlayer.update(this.buildPipState());
    }, 70);
  }

  private stopPipTicker(): void {
    if (this.pipTickTimer !== null) {
      clearInterval(this.pipTickTimer);
      this.pipTickTimer = null;
    }
  }

  private async handleTogglePip(): Promise<void> {
    const res = await this.pipPlayer.toggle(this.buildPipState());
    if (this.pipPlayer.isOpen()) {
      this.startPipTicker();
    } else {
      this.stopPipTicker();
    }
    if (!res.ok && res.reason) {
      this.showStatus(res.reason, 3200);
    }
  }

  private buildPipState() {
    const accentColor = this.getEffectiveAccentColor();
    if (this.waveOwnsBottomBar && this.currentTrack) {
      const liveTime = this.player?.audio.currentTime ?? this.currentTime;
      const active = findActiveLyricIndex(this.waveLyrics, liveTime);
      const lineIdx = active.lineIndex;
      const line = lineIdx >= 0 && this.waveLyrics ? this.waveLyrics.lines[lineIdx] ?? null : null;
      const nextLine =
        lineIdx >= 0 && this.waveLyrics ? this.waveLyrics.lines[lineIdx + 1]?.text ?? '' : '';
      const cachedArt = getMemoryCachedArtwork(this.currentTrack.id);
      const cachedIsAvatar =
        Boolean(this.currentTrack.user?.avatar_url) &&
        cachedArt?.resolvedUrl === this.currentTrack.user?.avatar_url &&
        Boolean(this.currentTrack.artwork_url);
      // Reuse the exact loaded cover URL from WaveBanner (already warm in browser cache!) or cached dataUrl
      const waveArtUrl =
        (this.currentWaveCoverTrackId === this.currentTrack.id && this.currentWaveCoverUrl) ||
        (!cachedIsAvatar ? cachedArt?.dataUrl || cachedArt?.resolvedUrl : '') ||
        this.currentTrack.artwork_url ||
        '';
      return {
        trackKey: `wave:${this.currentTrack.id}`,
        title: this.currentTrack.title,
        artist: this.currentTrack.user?.username ?? '',
        artworkUrl: waveArtUrl,
        fallbackArtworkUrl: this.currentTrack.user?.avatar_url || '',
        accentColor,
        playing: this.playing,
        liked: this.currentLiked,
        currentTime: liveTime,
        duration: this.duration,
        activeLyric: line?.text ?? '',
        lyricLine: line,
        lyricLineKey: `${this.currentTrack.id}:${lineIdx}`,
        lyricWordIndex: active.wordIndex,
        nextLyric: nextLine,
        isWave: true,
      };
    }

    const bottom = readBottomPlayerMeta();
    const lyrics = this.bottomNativeLyrics ?? this.pageLyrics;
    const t = this.nativeKaraokeTime || this.readBottomTimelineSeconds();
    const dur = this.nativeKaraokeDuration || this.readBottomTimelineTotalSeconds();
    const active = findActiveLyricIndex(lyrics, t);
    const lineIdx = active.lineIndex;
    const line = lineIdx >= 0 && lyrics ? lyrics.lines[lineIdx] ?? null : null;
    const nextLine = lineIdx >= 0 && lyrics ? lyrics.lines[lineIdx + 1]?.text ?? '' : '';
    return {
      trackKey: `native:${bottom?.artist ?? ''}|${bottom?.title ?? ''}`,
      title: bottom?.title ?? 'SoundCloud',
      artist: bottom?.artist ?? '',
      artworkUrl: bottom?.artworkUrl ?? '',
      accentColor,
      playing:
        this.nativePlaying ||
        Boolean(document.querySelector('.playControls .playControl.playing')),
      liked: Boolean(
        document.querySelector('.playControls .playbackSoundBadge__like.sc-button-selected'),
      ),
      currentTime: t,
      duration: dur,
      activeLyric: line?.text ?? '',
      lyricLine: line,
      lyricLineKey: `${bottom?.title ?? ''}:${lineIdx}`,
      lyricWordIndex: active.wordIndex,
      nextLyric: nextLine,
      isWave: false,
    };
  }

  private renderKaraoke(): void {
    if (!this.karaokeMountRoot || !this.karaokeHost?.isConnected) return;
    this.accentTheme.applyToShadowHost(this.karaokeHost);
    const t = this.karaokeTarget;
    const isWave = t?.source === 'wave';
    render(
      <KaraokeOverlay
        theme={this.theme}
        open={this.karaokeOpen && Boolean(t)}
        title={t?.title ?? ''}
        artist={t?.artist ?? ''}
        artworkUrl={t?.artworkUrl ?? ''}
        accentColor={t?.accentColor ?? '#ff5500'}
        lyrics={t?.lyrics ?? null}
        loading={t?.loading ?? false}
        currentTime={isWave ? this.currentTime : this.nativeKaraokeTime}
        duration={isWave ? this.duration : this.nativeKaraokeDuration || this.readBottomTimelineTotalSeconds()}
        playing={
          isWave
            ? this.playing
            : this.nativePlaying ||
              Boolean(document.querySelector('.playControls .playControl.playing'))
        }
        liquidGlassIntensity={this.liquidGlassConfig.intensity}
        onTogglePlay={() => {
          if (isWave) void this.handleTogglePlay();
          else document.querySelector<HTMLButtonElement>('.playControls .playControl')?.click();
        }}
        onPrev={() => {
          if (isWave) void this.playPrevious();
          else document.querySelector<HTMLButtonElement>('.playControls .skipControl__previous')?.click();
        }}
        onNext={() => {
          if (isWave) void this.playNext(false);
          else document.querySelector<HTMLButtonElement>('.playControls .skipControl__next')?.click();
        }}
        onSeek={(sec) => {
          if (isWave) {
            this.player?.seekTo(sec);
          } else {
            this.postToMain({ type: 'SEEK_NATIVE', seconds: sec });
            this.nativeKaraokeTime = sec;
            this.renderKaraoke();
          }
        }}
        onClose={() => {
          this.karaokeOpen = false;
          this.stopNativeKaraokeTimer();
          this.renderKaraoke();
        }}
      />,
      this.karaokeMountRoot,
    );
  }

  private syncMounts(): void {
    const path = location.pathname;
    if (isWaveRoute(path)) {
      this.mountWave();
    } else {
      this.unmountWave();
    }

    if (isSettingsRoute(path)) {
      this.mountEq();
    } else {
      this.unmountEq();
    }

    this.historyTab.sync(this.sessionHistoryList, this.theme, this.siteFontFamily, this.oledEnabled, this.liquidGlassConfig.intensity > 0);
    this.syncBottomBar();
    void this.probeTrackPageLyrics();
    void this.probeBottomPlayerLyrics();
  }

  private readBottomTimelineTotalSeconds(): number {
    const el = document.querySelector<HTMLElement>(
      '.playControls .playbackTimeline:not(.ouwave-timeline) .playbackTimeline__duration',
    );
    const txt = (el?.querySelector('span:last-child')?.textContent ?? el?.textContent ?? '').trim();
    const m = txt.match(/(\d+):(\d{2})(?::(\d{2}))?/);
    if (!m) return 0;
    if (m[3]) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    return Number(m[1]) * 60 + Number(m[2]);
  }

  private syncBottomBar(): void {
    const owns = this.waveOwnsBottomBar && Boolean(this.currentTrack);
    this.bottomSync.sync(
      {
        track: this.currentTrack,
        playing: this.playing,
        liked: this.tasteOnlyMode ? false : this.currentLiked,
        currentTime: this.currentTime,
        duration: this.duration,
        volume: this.player?.getVolume() ?? readSoundCloudVolume(),
        muted: this.player?.isMuted() ?? false,
      },
      owns,
    );

    if (owns) {
      this.trackPageSync.syncTrackHero({
        track: this.currentTrack,
        active: true,
        playing: this.playing,
        liked: this.tasteOnlyMode ? false : this.currentLiked,
        currentTime: this.currentTime,
        duration: this.duration,
      });
    } else {
      // Also mirror SoundCloud's native bottom player onto the track page card if webiIframe shows 0:00!
      const pageMeta = readTrackPageMeta();
      const bottomMeta = readBottomPlayerMeta();
      const sameNativeTrack = Boolean(
        pageMeta &&
          bottomMeta &&
          pageMeta.title.trim().toLowerCase() === bottomMeta.title.trim().toLowerCase(),
      );
      const nativeTime = this.nativeKaraokeTime || this.readBottomTimelineSeconds();
      const nativeDur = this.nativeKaraokeDuration || this.readBottomTimelineTotalSeconds();
      const nativeBtnPlaying = Boolean(
        document.querySelector('.playControls .playControl.playing'),
      );
      if (sameNativeTrack && (nativeTime > 0 || nativeBtnPlaying)) {
        const fakeTrack: ScTrack = {
          id: 0,
          title: bottomMeta!.title,
          user_id: 0,
          user: { id: 0, username: bottomMeta!.artist },
          duration: Math.round(nativeDur * 1000),
          permalink_url: location.href,
        };
        this.trackPageSync.syncTrackHero({
          track: fakeTrack,
          matchByTitle: true,
          active: true,
          playing: this.nativePlaying || nativeBtnPlaying,
          liked: Boolean(
            document.querySelector('.playControls .playbackSoundBadge__like.sc-button-selected'),
          ),
          currentTime: nativeTime,
          duration: nativeDur,
        });
      } else {
        this.trackPageSync.release();
      }
    }

    const showBottomLyrics = owns
      ? Boolean(this.waveLyrics)
      : Boolean(this.bottomNativeLyrics);
    this.trackPageSync.syncBottomLyricsButton(showBottomLyrics);
    this.trackPageSync.syncBottomPipButton(Boolean(owns ? this.currentTrack : readBottomPlayerMeta()));
    if (owns && this.trackPageSync.isViewingTrack(this.currentTrack)) {
      this.trackPageSync.syncTrackPageLyricsButton(Boolean(this.waveLyrics));
    }
    if (this.pipPlayer.isOpen()) {
      this.pipPlayer.update(this.buildPipState());
    }
    this.syncAutoAtmosphere(owns ? undefined : readBottomPlayerMeta()?.artworkUrl);
    if (this.experimentalModeEnabled) {
      this.boostBar.sync();
    }
  }

  private applyStoredWallpaper(media: StoredWallpaperMedia | null): void {
    if (this.bgObjectUrl) {
      URL.revokeObjectURL(this.bgObjectUrl);
      this.bgObjectUrl = '';
    }
    if (!media) {
      this.bgMediaUrl = '';
      this.bgIsVideo = false;
    } else if (media.blob) {
      const objUrl = URL.createObjectURL(media.blob);
      this.bgObjectUrl = objUrl;
      this.bgMediaUrl = objUrl;
      this.bgIsVideo = media.isVideo;
    } else if (media.dataUrl) {
      this.bgMediaUrl = media.dataUrl;
      this.bgIsVideo = false;
    } else {
      this.bgMediaUrl = '';
      this.bgIsVideo = false;
    }
    this.customBg.setState(this.bgConfig, this.bgMediaUrl, this.bgIsVideo);
    this.liquidGlass.setState(this.liquidGlassConfig, this.theme, this.oledEnabled);
    this.renderEq();
  }

  private getEffectiveAccentColor(): string {
    if (!this.autoAtmosphereEnabled) return this.accentColor;
    const raw = this.waveOwnsBottomBar
      ? this.currentPalette.primary
      : this.nativePalette.primary;
    return sanitizeAccentColor(raw || this.accentColor);
  }

  private applyEffectiveAccent(force = false): void {
    const eff = this.getEffectiveAccentColor();
    if (!force && eff === this.lastEffectiveAccent) return;
    this.lastEffectiveAccent = eff;
    this.accentTheme.setColor(eff);
    this.liquidGlass.setState(this.liquidGlassConfig, this.theme, this.oledEnabled);
    this.applyAccentToHosts();
  }

  private syncAutoAtmosphere(nativeArtworkUrl?: string): void {
    if (!this.autoAtmosphereEnabled) {
      this.autoAtm.setState(false, this.currentPalette, this.theme, this.oledEnabled);
      this.applyEffectiveAccent();
      return;
    }
    const owns = this.waveOwnsBottomBar && Boolean(this.currentTrack);
    if (owns) {
      this.autoAtm.setState(true, this.currentPalette, this.theme, this.oledEnabled);
      this.applyEffectiveAccent();
      return;
    }
    const url = nativeArtworkUrl?.trim() || '';
    if (url && url !== this.lastNativeArtUrl) {
      this.lastNativeArtUrl = url;
      void extractArtworkPalette(url).then((pal) => {
        if (this.lastNativeArtUrl === url) {
          this.nativePalette = pal;
          if (!this.waveOwnsBottomBar && this.autoAtmosphereEnabled) {
            this.autoAtm.setState(true, pal, this.theme, this.oledEnabled);
            this.applyEffectiveAccent();
          }
        }
      });
    } else if (!url && this.lastNativeArtUrl) {
      this.lastNativeArtUrl = '';
      this.nativePalette = DEFAULT_SC_PALETTE;
    }
    this.autoAtm.setState(true, this.nativePalette, this.theme, this.oledEnabled);
    this.applyEffectiveAccent();
  }

  private renderWave(): void {
    this.accentTheme.applyToShadowHost(this.waveHost);
    this.syncBottomBar();
    if (this.karaokeOpen && this.karaokeTarget?.source === 'wave') {
      this.renderKaraoke();
    }
    if (!this.waveMountRoot || !this.waveHost?.isConnected) return;
    render(
      <WaveBanner
        theme={this.theme}
        track={this.currentTrack}
        playing={this.playing}
        loading={this.loading}
        liked={this.currentLiked}
        canGoBack={this.sessionHistoryList.length > this.historyCursor + 1 || this.currentTime > 5}
        currentTime={this.currentTime}
        duration={this.duration}
        buffered={this.buffered}
        volume={this.player?.getVolume() ?? 0.85}
        muted={this.player?.isMuted() ?? false}
        filters={this.filters}
        palette={this.currentPalette}
        statusMessage={this.statusMessage}
        syncPulse={this.syncPulse}
        hasLyrics={Boolean(this.waveLyrics)}
        tasteOnlyMode={this.tasteOnlyMode}
        oledEnabled={this.oledEnabled}
        liquidGlassIntensity={this.liquidGlassConfig.intensity}
        accentColor={this.getEffectiveAccentColor()}
        defaultPlaylistTitle={this.defaultPlaylistTitle}
        addedToPlaylist={Boolean(this.currentTrack && this.addedPlaylistTrackId === this.currentTrack.id)}
        getAudioBands={() =>
          this.player?.getAudioBands() ?? { bass: 0, mid: 0, treble: 0, beat: 0 }
        }
        onTogglePlay={() => void this.handleTogglePlay()}
        onPrev={() => void this.playPrevious()}
        onNext={() => void this.playNext(false)}
        onSeek={(sec) => this.player?.seekTo(sec)}
        onVolume={(v) => {
          this.ensurePlayer().setVolume(v);
          this.renderWave();
        }}
        onToggleMute={() => {
          const p = this.ensurePlayer();
          p.setMuted(!p.isMuted());
          this.renderWave();
        }}
        onToggleLike={() => void this.handleToggleLike()}
        onDislike={() => void this.handleDislike()}
        onAddToPlaylist={() => void this.handleAddToPlaylist()}
        onOpenLyrics={() => void this.openLyricsFromContext()}
        onTogglePip={() => void this.handleTogglePip()}
        onChangeFilters={(f) => void this.handleChangeFilters(f)}
        onCoverLoaded={(trackId, coverUrl) => {
          if (this.currentTrack?.id !== trackId) return;
          this.currentWaveCoverTrackId = trackId;
          this.currentWaveCoverUrl = coverUrl;
          if (this.pipPlayer.isOpen()) {
            this.pipPlayer.update(this.buildPipState());
          }
          void extractArtworkPalette(coverUrl).then((pal) => {
            if (this.currentTrack?.id === trackId) {
              this.currentPalette = pal;
              this.syncAutoAtmosphere();
              this.applyEffectiveAccent();
              this.renderWave();
            }
          });
        }}
      />,
      this.waveMountRoot,
    );
  }

  private applyAccentToHosts(): void {
    this.accentTheme.applyToShadowHost(this.waveHost);
    this.accentTheme.applyToShadowHost(this.eqHost);
    this.accentTheme.applyToShadowHost(this.karaokeHost);
    this.accentTheme.applyToShadowHost(document.getElementById('ouwave-history-panel-host'));
  }

  private renderEq(): void {
    if (!this.eqMountRoot || !this.eqHost?.isConnected) return;
    this.applyAccentToHosts();
    render(
      <SettingsEqualizer
        theme={this.theme}
        settings={this.eqSettings}
        nativeStatus={this.nativeEqStatus}
        oledEnabled={this.oledEnabled}
        snowEnabled={this.snowEnabled}
        crossfadeSeconds={this.crossfadeSeconds}
        liquidGlassConfig={this.liquidGlassConfig}
        accentColor={this.accentColor}
        autoAtmosphereEnabled={this.autoAtmosphereEnabled}
        bgConfig={this.bgConfig}
        bgPreviewUrl={this.bgMediaUrl}
        bgIsVideo={this.bgIsVideo}
        localizerEnabled={this.localizerEnabled}
        tasteOnlyMode={this.tasteOnlyMode}
        adBlockEnabled={this.adBlockEnabled}
        hideUnavailableTracks={this.hideUnavailableTracks}
        normalizerEnabled={this.normalizerEnabled}
        experimentalModeEnabled={this.experimentalModeEnabled}
        ramOptimizationEnabled={this.ramOptimizationEnabled}
        memStats={this.memStats}
        trimStatus={this.trimStatus}
        onChange={(next) => void this.handleEqChange(next)}
        onToggleOled={(enabled) => {
          this.oledEnabled = enabled;
          this.oledController.setState(enabled, this.theme);
          this.syncAutoAtmosphere();
          this.customBg.setState(this.bgConfig, this.bgMediaUrl, this.bgIsVideo);
          this.liquidGlass.setState(this.liquidGlassConfig, this.theme, this.oledEnabled);
          this.renderWave();
          this.renderEq();
          this.historyTab.sync(this.sessionHistoryList, this.theme, this.siteFontFamily, this.oledEnabled, this.liquidGlassConfig.intensity > 0);
          void setOledEnabled(enabled);
        }}
        onToggleSnow={(enabled) => {
          this.snowEnabled = enabled;
          this.snowOverlay.setEnabled(enabled);
          this.renderEq();
          void setSnowEnabled(enabled);
        }}
        onChangeCrossfade={(seconds) => {
          this.crossfadeSeconds = seconds;
          this.player?.setCrossfadeSeconds(seconds);
          this.renderEq();
          void setCrossfadeSeconds(seconds);
        }}
        onChangeLiquidGlassConfig={(next) => {
          this.liquidGlassConfig = sanitizeLiquidGlassConfig(next, next.intensity);
          this.liquidGlass.setState(this.liquidGlassConfig, this.theme, this.oledEnabled);
          this.renderWave();
          this.renderEq();
          this.renderKaraoke();
          this.historyTab.sync(this.sessionHistoryList, this.theme, this.siteFontFamily, this.oledEnabled, this.liquidGlassConfig.intensity > 0);
          void setLiquidGlassConfig(this.liquidGlassConfig);
        }}
        onChangeAccent={(color) => {
          this.accentColor = sanitizeAccentColor(color);
          this.applyEffectiveAccent(true);
          this.renderWave();
          this.renderEq();
          this.renderKaraoke();
          void setAccentColor(this.accentColor);
        }}
        onToggleAutoAtmosphere={(enabled) => {
          this.autoAtmosphereEnabled = enabled;
          this.syncAutoAtmosphere(
            this.waveOwnsBottomBar ? undefined : readBottomPlayerMeta()?.artworkUrl,
          );
          this.applyEffectiveAccent(true);
          this.renderWave();
          this.renderEq();
          this.renderKaraoke();
          void setAutoAtmosphereEnabled(enabled);
        }}
        onChangeBgConfig={(next) => {
          this.bgConfig = sanitizeCustomBgConfig(next);
          this.customBg.setState(this.bgConfig, this.bgMediaUrl, this.bgIsVideo);
          this.liquidGlass.setState(this.liquidGlassConfig, this.theme, this.oledEnabled);
          this.renderEq();
          void setCustomBgConfig(this.bgConfig);
        }}
        onUploadWallpaperMedia={(media) => {
          this.bgConfig = sanitizeCustomBgConfig({
            ...this.bgConfig,
            enabled: true,
            hasImage: true,
            mediaType: media.isVideo ? 'video' : 'image',
          });
          this.applyStoredWallpaper(media);
          const savePromise = media.blob
            ? saveCustomWallpaperMedia(media.blob, media.mimeType)
            : saveCustomWallpaper(media.dataUrl ?? '');
          void savePromise.then(() => setCustomBgConfig(this.bgConfig));
        }}
        onRemoveWallpaper={() => {
          this.bgConfig = sanitizeCustomBgConfig({
            ...this.bgConfig,
            enabled: false,
            hasImage: false,
            mediaType: 'image',
          });
          this.applyStoredWallpaper(null);
          void clearCustomWallpaper().then(() => setCustomBgConfig(this.bgConfig));
        }}
        onToggleLocalizer={(enabled) => {
          this.localizerEnabled = enabled;
          this.renderEq();
          void setLocalizerEnabled(enabled);
        }}
        onToggleTasteOnly={(enabled) => {
          this.tasteOnlyMode = enabled;
          this.renderWave();
          this.renderEq();
          void setTasteOnlyMode(enabled);
        }}
        onToggleAdBlock={(enabled) => {
          this.adBlockEnabled = enabled;
          this.adBlocker.setEnabled(enabled);
          this.renderEq();
          void setAdBlockEnabled(enabled);
        }}
        onToggleHideUnavailable={(enabled) => {
          this.hideUnavailableTracks = enabled;
          this.unavailableHider.setEnabled(enabled);
          this.renderEq();
          void setHideUnavailableTracks(enabled);
        }}
        onToggleNormalizer={(enabled) => {
          this.normalizerEnabled = enabled;
          this.applyAudioExtras();
          this.renderEq();
          void setNormalizerEnabled(enabled);
        }}
        onToggleExperimental={(enabled) => {
          this.experimentalModeEnabled = enabled;
          if (!enabled) {
            this.boostMultiplier = 1;
            void setBoostMultiplier(1);
          }
          this.applyAudioExtras();
          this.boostBar.setState(this.experimentalModeEnabled, this.boostMultiplier);
          this.renderEq();
          void setExperimentalModeEnabled(enabled);
        }}
        onToggleRamOpt={(enabled) => {
          this.ramOptimizationEnabled = enabled;
          this.domOptimizer.setEnabled(enabled);
          this.postToMain({ type: 'SET_RAM_OPT', enabled });
          this.renderEq();
          void setRamOptimizationEnabled(enabled);
        }}
        onRefreshMemory={() => {
          void this.refreshSettingsMemory();
        }}
        onTrimNow={() => {
          void this.trimSettingsMemoryNow();
        }}
      />,
      this.eqMountRoot,
    );
  }

  private async refreshSettingsMemory(): Promise<void> {
    const stats = (await this.handleRuntimeMessage({ type: 'GET_SC_STATS' })) as MemoryStats;
    this.memStats = stats;
    this.renderEq();
  }

  private async trimSettingsMemoryNow(): Promise<void> {
    this.trimStatus = 'Чищу…';
    this.renderEq();
    const res = (await this.handleRuntimeMessage({ type: 'TRIM_SC_NOW' })) as {
      ok?: boolean;
      trimmedBuffers?: number;
      detachedCleaned?: number;
    };
    await this.refreshSettingsMemory();
    this.trimStatus =
      res.trimmedBuffers && res.trimmedBuffers > 0
        ? `Очищено буферов: ${res.trimmedBuffers}`
        : 'Память проверена';
    this.renderEq();
    if (this.trimStatusTimer !== null) clearTimeout(this.trimStatusTimer);
    this.trimStatusTimer = window.setTimeout(() => {
      this.trimStatus = null;
      this.renderEq();
    }, 2800);
  }
}

const app = new OuWaveContentApp();
void app.init();
