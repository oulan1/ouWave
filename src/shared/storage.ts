import { DEFAULT_EQ_SETTINGS, clampDb, normalizeBands } from './eq-presets';
import {
  STORAGE_KEYS,
  type CustomBackgroundConfig,
  type EqualizerSettings,
  type ExtensionSettings,
  type LiquidGlassConfig,
  type UpdateCache,
} from './types';

export const DEFAULT_ACCENT_COLOR = '#ff5500';

export const ACCENT_PRESETS: { id: string; name: string; color: string }[] = [
  { id: 'sc', name: 'SoundCloud', color: '#ff5500' },
  { id: 'purple', name: 'ouWave', color: '#a855f7' },
  { id: 'emerald', name: 'Изумруд', color: '#10b981' },
  { id: 'blue', name: 'Океан', color: '#38bdf8' },
  { id: 'rose', name: 'Роза', color: '#f43f5e' },
  { id: 'gold', name: 'Золото', color: '#f59e0b' },
  { id: 'crimson', name: 'Рубин', color: '#ef4444' },
  { id: 'ice', name: 'Лёд', color: '#e2e8f0' },
];

export const DEFAULT_CUSTOM_BG_CONFIG: CustomBackgroundConfig = {
  enabled: false,
  hasImage: false,
  brightness: 85,
  blurPx: 4,
  dimOpacity: 42,
  noise: 12,
  saturation: 110,
  scale: 105,
};

export const DEFAULT_LIQUID_GLASS_CONFIG: LiquidGlassConfig = {
  intensity: 100,
  blurPx: 2.5,
  refraction: 0.25,
  chromAberration: 0.015,
  edgeHighlight: 0.02,
  topSpecular: 0.04,
  opacity: 0.2,
  saturation: 1.5,
  brightness: 1.1,
  cornerRadius: 24,
  shadowOpacity: 0.02,
};

export function sanitizeAccentColor(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return DEFAULT_ACCENT_COLOR;
}

export function sanitizeCustomBgConfig(
  raw?: Partial<CustomBackgroundConfig> | null,
): CustomBackgroundConfig {
  const d = DEFAULT_CUSTOM_BG_CONFIG;
  if (!raw || typeof raw !== 'object') return { ...d };
  return {
    enabled: Boolean(raw.enabled),
    hasImage: Boolean(raw.hasImage),
    mediaType: raw.mediaType === 'video' ? 'video' : 'image',
    brightness: Math.round(clampNum(raw.brightness, 20, 160, d.brightness)),
    blurPx: Math.round(clampNum(raw.blurPx, 0, 24, d.blurPx) * 2) / 2,
    dimOpacity: Math.round(clampNum(raw.dimOpacity, 0, 85, d.dimOpacity)),
    noise: Math.round(clampNum(raw.noise, 0, 60, d.noise)),
    saturation: Math.round(clampNum(raw.saturation, 0, 200, d.saturation)),
    scale: Math.round(clampNum(raw.scale, 100, 130, d.scale)),
  };
}

function clampNum(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeLiquidGlassConfig(
  raw?: Partial<LiquidGlassConfig> | null,
  fallbackIntensity = 0,
): LiquidGlassConfig {
  const d = DEFAULT_LIQUID_GLASS_CONFIG;
  if (!raw || typeof raw !== 'object') {
    return { ...d, intensity: sanitizeLiquidGlassIntensity(fallbackIntensity) };
  }
  return {
    intensity: Math.round(clampNum(raw.intensity, 0, 100, fallbackIntensity)),
    blurPx: Math.round(clampNum(raw.blurPx, 0, 32, d.blurPx) * 2) / 2,
    refraction: Math.round(clampNum(raw.refraction, 0, 1.5, d.refraction) * 100) / 100,
    chromAberration: Math.round(clampNum(raw.chromAberration, 0, 0.15, d.chromAberration) * 1000) / 1000,
    edgeHighlight: Math.round(clampNum(raw.edgeHighlight, 0, 1, d.edgeHighlight) * 100) / 100,
    topSpecular: Math.round(clampNum(raw.topSpecular, 0, 1, d.topSpecular) * 100) / 100,
    opacity: Math.round(clampNum(raw.opacity, 0.05, 0.9, d.opacity) * 100) / 100,
    saturation: Math.round(clampNum(raw.saturation, 0.5, 2.2, d.saturation) * 100) / 100,
    brightness: Math.round(clampNum(raw.brightness, 0.6, 1.4, d.brightness) * 100) / 100,
    cornerRadius: Math.round(clampNum(raw.cornerRadius, 4, 40, d.cornerRadius)),
    shadowOpacity: Math.round(clampNum(raw.shadowOpacity, 0, 0.8, d.shadowOpacity) * 100) / 100,
  };
}

export const DEFAULT_UPDATE_CACHE: UpdateCache = {
  lastCheckedAt: 0,
  latestVersion: null,
  releaseUrl: null,
  zipAssetUrl: null,
  hasUpdate: false,
};

export function sanitizeEqSettings(raw?: Partial<EqualizerSettings> | null): EqualizerSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_EQ_SETTINGS, bands: [...DEFAULT_EQ_SETTINGS.bands], customPresets: [] };
  }
  const customPresets = Array.isArray(raw.customPresets)
    ? raw.customPresets
        .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
        .map((p) => ({
          id: p.id,
          name: p.name.slice(0, 40),
          bands: normalizeBands(Array.isArray(p.bands) ? p.bands : []),
          preamp: clampDb(p.preamp ?? 0),
          custom: true,
        }))
    : [];

  return {
    enabled: Boolean(raw.enabled),
    activePresetId: typeof raw.activePresetId === 'string' ? raw.activePresetId : 'flat',
    bands: normalizeBands(Array.isArray(raw.bands) ? raw.bands : []),
    preamp: clampDb(raw.preamp ?? 0),
    customPresets,
  };
}

const TASTE_ONLY_MIGRATION_KEY = 'ouwave_taste_only_default_v35';
const LG_DEFAULTS_MIGRATION_KEY = 'ouwave_lg_defaults_v43';

export function sanitizeCrossfadeSeconds(raw: unknown): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 0;
  if (n <= 0) return 0;
  if (n < 2) return 2;
  return Math.min(8, n);
}

export function sanitizeLiquidGlassIntensity(raw: unknown): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 0;
  return Math.max(0, Math.min(100, n));
}

export function sanitizeBoostMultiplier(raw: unknown): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 1;
  return Math.max(1, Math.min(5, n));
}

export async function getStorageValues(): Promise<ExtensionSettings> {
  const raw = await chrome.storage.local.get([
    STORAGE_KEYS.localizerEnabled,
    STORAGE_KEYS.ramOptimizationEnabled,
    STORAGE_KEYS.adBlockEnabled,
    STORAGE_KEYS.hideUnavailableTracks,
    STORAGE_KEYS.normalizerEnabled,
    STORAGE_KEYS.experimentalModeEnabled,
    STORAGE_KEYS.boostMultiplier,
    STORAGE_KEYS.tasteOnlyMode,
    STORAGE_KEYS.snowEnabled,
    STORAGE_KEYS.oledEnabled,
    STORAGE_KEYS.autoAtmosphereEnabled,
    STORAGE_KEYS.crossfadeSeconds,
    STORAGE_KEYS.liquidGlassIntensity,
    STORAGE_KEYS.liquidGlassConfig,
    STORAGE_KEYS.accentColor,
    STORAGE_KEYS.customBackground,
    TASTE_ONLY_MIGRATION_KEY,
    LG_DEFAULTS_MIGRATION_KEY,
    STORAGE_KEYS.defaultPlaylistId,
    STORAGE_KEYS.defaultPlaylistTitle,
    STORAGE_KEYS.equalizer,
    STORAGE_KEYS.updateCache,
  ]);

  let tasteOnlyMode: boolean;
  if (raw[TASTE_ONLY_MIGRATION_KEY] !== true) {
    tasteOnlyMode = true;
    try {
      await chrome.storage.local.set({
        [STORAGE_KEYS.tasteOnlyMode]: true,
        [TASTE_ONLY_MIGRATION_KEY]: true,
      });
    } catch {
      // ignore read-only storage mocks
    }
  } else {
    tasteOnlyMode =
      typeof raw[STORAGE_KEYS.tasteOnlyMode] === 'boolean'
        ? raw[STORAGE_KEYS.tasteOnlyMode]
        : true; // ON by default
  }

  let liquidGlassConfig: LiquidGlassConfig;
  if (raw[LG_DEFAULTS_MIGRATION_KEY] !== true) {
    liquidGlassConfig = { ...DEFAULT_LIQUID_GLASS_CONFIG };
    try {
      await chrome.storage.local.set({
        [STORAGE_KEYS.liquidGlassIntensity]: liquidGlassConfig.intensity,
        [STORAGE_KEYS.liquidGlassConfig]: liquidGlassConfig,
        [LG_DEFAULTS_MIGRATION_KEY]: true,
      });
    } catch {
      // ignore read-only storage mocks
    }
  } else {
    liquidGlassConfig = sanitizeLiquidGlassConfig(
      raw[STORAGE_KEYS.liquidGlassConfig] as Partial<LiquidGlassConfig> | undefined,
      sanitizeLiquidGlassIntensity(raw[STORAGE_KEYS.liquidGlassIntensity]),
    );
  }

  return {
    localizerEnabled:
      typeof raw[STORAGE_KEYS.localizerEnabled] === 'boolean'
        ? raw[STORAGE_KEYS.localizerEnabled]
        : true, // ON by default per spec
    ramOptimizationEnabled:
      typeof raw[STORAGE_KEYS.ramOptimizationEnabled] === 'boolean'
        ? raw[STORAGE_KEYS.ramOptimizationEnabled]
        : true,
    adBlockEnabled:
      typeof raw[STORAGE_KEYS.adBlockEnabled] === 'boolean'
        ? raw[STORAGE_KEYS.adBlockEnabled]
        : true,
    hideUnavailableTracks: Boolean(raw[STORAGE_KEYS.hideUnavailableTracks]),
    normalizerEnabled: Boolean(raw[STORAGE_KEYS.normalizerEnabled]),
    experimentalModeEnabled: Boolean(raw[STORAGE_KEYS.experimentalModeEnabled]),
    boostMultiplier: sanitizeBoostMultiplier(raw[STORAGE_KEYS.boostMultiplier]),
    tasteOnlyMode,
    snowEnabled: Boolean(raw[STORAGE_KEYS.snowEnabled]),
    oledEnabled: Boolean(raw[STORAGE_KEYS.oledEnabled]),
    autoAtmosphereEnabled: Boolean(raw[STORAGE_KEYS.autoAtmosphereEnabled]),
    crossfadeSeconds: sanitizeCrossfadeSeconds(raw[STORAGE_KEYS.crossfadeSeconds]),
    liquidGlassIntensity: liquidGlassConfig.intensity,
    liquidGlassConfig,
    accentColor: sanitizeAccentColor(raw[STORAGE_KEYS.accentColor]),
    customBackground: sanitizeCustomBgConfig(
      raw[STORAGE_KEYS.customBackground] as Partial<CustomBackgroundConfig> | undefined,
    ),
    defaultPlaylistId:
      typeof raw[STORAGE_KEYS.defaultPlaylistId] === 'number'
        ? raw[STORAGE_KEYS.defaultPlaylistId]
        : null,
    defaultPlaylistTitle:
      typeof raw[STORAGE_KEYS.defaultPlaylistTitle] === 'string'
        ? raw[STORAGE_KEYS.defaultPlaylistTitle]
        : '',
    equalizer: sanitizeEqSettings(raw[STORAGE_KEYS.equalizer]),
    updateCache:
      raw[STORAGE_KEYS.updateCache] && typeof raw[STORAGE_KEYS.updateCache] === 'object'
        ? { ...DEFAULT_UPDATE_CACHE, ...raw[STORAGE_KEYS.updateCache] }
        : { ...DEFAULT_UPDATE_CACHE },
  };
}

export async function setLocalizerEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.localizerEnabled]: enabled });
}

export async function setRamOptimizationEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.ramOptimizationEnabled]: enabled });
}

export async function setAdBlockEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.adBlockEnabled]: enabled });
}

export async function setHideUnavailableTracks(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.hideUnavailableTracks]: enabled });
}

export async function setNormalizerEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.normalizerEnabled]: enabled });
}

export async function setExperimentalModeEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.experimentalModeEnabled]: enabled });
}

export async function setBoostMultiplier(multiplier: number): Promise<number> {
  const clean = sanitizeBoostMultiplier(multiplier);
  await chrome.storage.local.set({ [STORAGE_KEYS.boostMultiplier]: clean });
  return clean;
}

export async function setTasteOnlyMode(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.tasteOnlyMode]: enabled });
}

export async function setSnowEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.snowEnabled]: enabled });
}

export async function setOledEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.oledEnabled]: enabled });
}

export async function setAutoAtmosphereEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.autoAtmosphereEnabled]: enabled });
}

export async function setCrossfadeSeconds(seconds: number): Promise<number> {
  const val = sanitizeCrossfadeSeconds(seconds);
  await chrome.storage.local.set({ [STORAGE_KEYS.crossfadeSeconds]: val });
  return val;
}

export async function setLiquidGlassIntensity(intensity: number): Promise<number> {
  const val = sanitizeLiquidGlassIntensity(intensity);
  await chrome.storage.local.set({ [STORAGE_KEYS.liquidGlassIntensity]: val });
  return val;
}

export async function setLiquidGlassConfig(config: LiquidGlassConfig): Promise<LiquidGlassConfig> {
  const clean = sanitizeLiquidGlassConfig(config, config.intensity);
  await chrome.storage.local.set({
    [STORAGE_KEYS.liquidGlassIntensity]: clean.intensity,
    [STORAGE_KEYS.liquidGlassConfig]: clean,
  });
  return clean;
}

export async function setAccentColor(color: string): Promise<string> {
  const clean = sanitizeAccentColor(color);
  await chrome.storage.local.set({ [STORAGE_KEYS.accentColor]: clean });
  return clean;
}

export async function setCustomBgConfig(
  config: CustomBackgroundConfig,
): Promise<CustomBackgroundConfig> {
  const clean = sanitizeCustomBgConfig(config);
  await chrome.storage.local.set({ [STORAGE_KEYS.customBackground]: clean });
  return clean;
}

export async function setDefaultPlaylist(id: number | null, title: string): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.defaultPlaylistId]: id,
    [STORAGE_KEYS.defaultPlaylistTitle]: title,
  });
}

export async function getEqualizerSettings(): Promise<EqualizerSettings> {
  const raw = await chrome.storage.local.get(STORAGE_KEYS.equalizer);
  return sanitizeEqSettings(raw[STORAGE_KEYS.equalizer]);
}

export async function setEqualizerSettings(settings: EqualizerSettings): Promise<EqualizerSettings> {
  const sanitized = sanitizeEqSettings(settings);
  await chrome.storage.local.set({ [STORAGE_KEYS.equalizer]: sanitized });
  return sanitized;
}

export async function getUpdateCache(): Promise<UpdateCache> {
  const raw = await chrome.storage.local.get(STORAGE_KEYS.updateCache);
  return raw[STORAGE_KEYS.updateCache]
    ? { ...DEFAULT_UPDATE_CACHE, ...raw[STORAGE_KEYS.updateCache] }
    : { ...DEFAULT_UPDATE_CACHE };
}

export async function setUpdateCache(cache: UpdateCache): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.updateCache]: cache });
}
