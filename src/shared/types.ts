export type MoodMode = 'default' | 'favorite' | 'unfamiliar' | 'popular' | 'niche';

export type ActivityMode =
  | 'none'
  | 'study'
  | 'workout'
  | 'commute'
  | 'chill'
  | 'night'
  | 'party';

export type LanguageFilter = 'any' | 'ru' | 'foreign' | 'instrumental';

export interface WaveFilters {
  mood: MoodMode;
  activity: ActivityMode;
  genres: string[];
  language: LanguageFilter;
}

export interface ScTranscodingFormat {
  protocol: 'hls' | 'progressive' | string;
  mime_type: string;
}

export interface ScTranscoding {
  url: string;
  preset?: string;
  duration?: number;
  snipped?: boolean;
  format: ScTranscodingFormat;
}

export interface ScUser {
  id: number;
  username: string;
  permalink_url?: string;
  avatar_url?: string;
}

export interface ScTrack {
  id: number;
  title: string;
  user_id: number;
  user: ScUser;
  genre?: string;
  tag_list?: string;
  description?: string;
  duration: number;
  policy?: string;
  artwork_url?: string | null;
  permalink_url: string;
  playback_count?: number;
  likes_count?: number;
  reposts_count?: number;
  comment_count?: number;
  created_at?: string;
  media?: {
    transcodings: ScTranscoding[];
  };
}

export interface ResolvedTrackStream {
  track: ScTrack;
  streamUrl: string;
  protocol: 'hls' | 'progressive';
  resolvedAt: number;
}

export interface SessionHistoryItem {
  trackId: number;
  title: string;
  artist: string;
  artistId: number;
  artworkUrl: string;
  permalinkUrl: string;
  artistUrl: string;
  duration: number;
  playedAt: number;
  genre?: string;
}

export interface CachedArtworkRecord {
  trackId: number;
  dataUrl: string;
  resolvedUrl?: string;
  cachedAt: number;
}

export type SmartMixId = 'daily' | 'forgotten' | 'discovery';

export interface SmartMixRecord {
  id: SmartMixId;
  title: string;
  subtitle: string;
  tracks: ScTrack[];
  updatedAt: number;
}

export interface WeightRecord {
  key: string;
  label: string;
  weight: number;
  updatedAt: number;
}

export interface TrackHistoryRecord {
  trackId: number;
  artistId: number;
  genre: string;
  playedAt: number;
  cooldownUntil: number;
  lastOutcome?: 'finished' | 'engaged' | 'skip_early' | 'skip_mid' | 'skip_late' | 'dislike' | 'like';
  disliked?: boolean;
  liked?: boolean;
}

export interface BannedTrackRecord {
  trackId: number;
  title: string;
  artist: string;
  artistId: number;
  bannedAt: number;
}

export interface MutedArtistRecord {
  artistId: number;
  name: string;
  dislikes: number;
  muted: boolean;
  mutedAt?: number;
}

export interface EqualizerPreset {
  id: string;
  name: string;
  bands: number[]; // 10 values in [-12, 12]
  preamp: number; // [-12, 12]
  custom?: boolean;
}

export interface EqualizerSettings {
  enabled: boolean;
  activePresetId: string;
  bands: number[]; // 10 values in [-12, 12]
  preamp: number; // [-12, 12]
  customPresets: EqualizerPreset[];
}

export interface UpdateCache {
  lastCheckedAt: number;
  latestVersion: string | null;
  releaseUrl: string | null;
  zipAssetUrl: string | null;
  exeAssetUrl?: string | null;
  hasUpdate: boolean;
}

export interface SessionInfo {
  clientId: string | null;
  oauthToken: string | null;
  currentUser: ScUser | null;
}

export interface MemoryStats {
  available: boolean;
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
  trackedBuffers?: number;
}

export type NativeEqStatus = 'idle' | 'connected' | 'cors-blocked' | 'unsupported';

export interface OwnedPlaylistSummary {
  id: number;
  title: string;
  trackCount: number;
}

export interface LiquidGlassConfig {
  intensity: number; // 0..100 (0 = completely off)
  blurPx: number; // 0..32
  refraction: number; // 0..1.5
  chromAberration: number; // 0..0.15
  edgeHighlight: number; // 0..1 (0 = no white edge glow!)
  topSpecular: number; // 0..1 (0 = no top bright line!)
  opacity: number; // 0.05..0.9
  saturation: number; // 0.5..2.2
  brightness: number; // 0.6..1.4
  cornerRadius: number; // 4..40
  shadowOpacity: number; // 0..0.8
}

export interface CustomBackgroundConfig {
  enabled: boolean;
  hasImage: boolean;
  mediaType?: 'image' | 'video';
  brightness: number; // 20..160 (%)
  blurPx: number; // 0..24
  dimOpacity: number; // 0..85 (%)
  noise: number; // 0..60 (%)
  saturation: number; // 0..200 (%)
  scale: number; // 100..130 (%)
}

export type BadgeIconKind = 'hammer' | 'cloud' | 'star' | 'heart' | 'crown' | 'bolt';

export interface RemoteBadgeEntry {
  icon: BadgeIconKind;
  badgeColor: [string, string, string];
  nameColor: string;
  nameHoverColor: string;
  tooltip: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
}

export interface ExtensionSettings {
  localizerEnabled: boolean;
  ramOptimizationEnabled: boolean;
  adBlockEnabled: boolean;
  hideUnavailableTracks: boolean;
  normalizerEnabled: boolean;
  experimentalModeEnabled: boolean;
  boostMultiplier: number; // 1 | 2 | 3 | 4 | 5
  tasteOnlyMode: boolean;
  snowEnabled: boolean;
  oledEnabled: boolean;
  autoAtmosphereEnabled: boolean;
  crossfadeSeconds: number;
  liquidGlassIntensity: number;
  liquidGlassConfig: LiquidGlassConfig;
  accentColor: string;
  customBackground: CustomBackgroundConfig;
  defaultPlaylistId: number | null;
  defaultPlaylistTitle: string;
  equalizer: EqualizerSettings;
  updateCache: UpdateCache;
}

export const STORAGE_KEYS = {
  localizerEnabled: 'ouwave_localizer_enabled',
  ramOptimizationEnabled: 'ouwave_ram_opt_enabled',
  adBlockEnabled: 'ouwave_adblock_enabled',
  hideUnavailableTracks: 'ouwave_hide_unavailable_tracks',
  normalizerEnabled: 'ouwave_normalizer_enabled',
  experimentalModeEnabled: 'ouwave_experimental_mode_enabled',
  boostMultiplier: 'ouwave_boost_multiplier',
  tasteOnlyMode: 'ouwave_taste_only_mode',
  snowEnabled: 'ouwave_snow_enabled',
  oledEnabled: 'ouwave_oled_enabled',
  autoAtmosphereEnabled: 'ouwave_auto_atmosphere_enabled',
  crossfadeSeconds: 'ouwave_crossfade_seconds',
  liquidGlassIntensity: 'ouwave_liquid_glass',
  liquidGlassConfig: 'ouwave_liquid_glass_config',
  accentColor: 'ouwave_accent_color',
  customBackground: 'ouwave_custom_bg_config',
  defaultPlaylistId: 'ouwave_default_playlist_id',
  defaultPlaylistTitle: 'ouwave_default_playlist_title',
  equalizer: 'ouwave_eq_settings',
  updateCache: 'ouwave_update_cache',
} as const;

export interface ListenEventRecord {
  id?: number;
  ts: number;
  hour: number; // 0..23
  seconds: number;
  artist: string;
  genre: string;
  source: 'wave' | 'native';
}

export interface ListeningStatsPeriod {
  totalSeconds: number;
  trackCount: number;
  waveCount: number;
  nativeCount: number;
  favoriteHour: number | null;
  hourlySeconds: number[]; // length 24
  topGenres: { label: string; seconds: number }[];
  topArtists: { label: string; seconds: number }[];
}

export interface ListeningStatsSummary {
  week: ListeningStatsPeriod;
  month: ListeningStatsPeriod;
}

export const DEFAULT_WAVE_FILTERS: WaveFilters = {
  mood: 'default',
  activity: 'none',
  genres: [],
  language: 'any',
};

export interface ScScoringState {
  artistWeights: Map<number, number>;
  genreWeights: Map<string, number>;
  tagWeights: Map<string, number>;
  trackHistory: Map<number, TrackHistoryRecord>;
  bannedTrackIds: Set<number>;
  mutedArtistIds: Set<number>;
  likedTrackIds: Set<number>;
  sessionHistoryTrackIds: Set<number>;
}

export type RuntimeMessage =
  | { type: 'CHECK_UPDATE'; force?: boolean }
  | { type: 'PERFORM_UPDATE' }
  | { type: 'OPEN_EXTENSIONS_TAB' }
  | { type: 'OPEN_SC_SETTINGS' }
  | { type: 'GET_SC_STATS' }
  | { type: 'TRIM_SC_NOW' }
  | { type: 'GET_WAVE_DASHBOARD' }
  | { type: 'GET_LISTENING_STATS' }
  | { type: 'GET_OWNED_PLAYLISTS' }
  | { type: 'UNMUTE_ARTIST'; artistId: number }
  | { type: 'UNBAN_TRACK'; trackId: number }
  | { type: 'RESET_WAVE' }
  | { type: 'NAVIGATE_SC'; path: string }
  | { type: 'FIND_EXTERNAL_ARTWORK'; title: string; artist?: string }
  | { type: 'GET_REMOTE_BADGES'; force?: boolean }
  | { type: 'GET_POPUP_STATE' };

export interface WaveDashboardData {
  genresTop: WeightRecord[];
  genresBottom: WeightRecord[];
  artistsTop: WeightRecord[];
  artistsBottom: WeightRecord[];
  tagsTop: WeightRecord[];
  tagsBottom: WeightRecord[];
  mutedArtists: MutedArtistRecord[];
  bannedTracks: BannedTrackRecord[];
}
