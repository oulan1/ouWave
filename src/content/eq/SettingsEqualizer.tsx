import { useState } from 'preact/hooks';
import {
  BUILTIN_EQ_PRESETS,
  DEFAULT_EQ_SETTINGS,
  EQ_LABELS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  applyPresetToSettings,
  clampDb,
} from '../../shared/eq-presets';
import type {
  CustomBackgroundConfig,
  EqualizerPreset,
  EqualizerSettings,
  LiquidGlassConfig,
  MemoryStats,
  NativeEqStatus,
} from '../../shared/types';
import type { SiteTheme } from '../theme';
import { LiquidGlassLab } from './LiquidGlassLab';
import { SystemSettings } from './SystemSettings';
import { ThemeStudio, type UploadedWallpaperMedia } from './ThemeStudio';

type SettingsTabId = 'eq' | 'theme' | 'system';

export interface SettingsEqualizerProps {
  theme: SiteTheme;
  settings: EqualizerSettings;
  nativeStatus: NativeEqStatus;
  oledEnabled: boolean;
  snowEnabled: boolean;
  crossfadeSeconds: number;
  liquidGlassConfig: LiquidGlassConfig;
  accentColor: string;
  autoAtmosphereEnabled: boolean;
  bgConfig: CustomBackgroundConfig;
  bgPreviewUrl: string;
  bgIsVideo: boolean;
  localizerEnabled: boolean;
  tasteOnlyMode: boolean;
  adBlockEnabled: boolean;
  hideUnavailableTracks: boolean;
  normalizerEnabled: boolean;
  experimentalModeEnabled: boolean;
  ramOptimizationEnabled: boolean;
  memStats: MemoryStats | null;
  trimStatus: string | null;
  onChange: (next: EqualizerSettings) => void;
  onToggleOled: (enabled: boolean) => void;
  onToggleSnow: (enabled: boolean) => void;
  onChangeCrossfade: (seconds: number) => void;
  onChangeLiquidGlassConfig: (next: LiquidGlassConfig) => void;
  onChangeAccent: (color: string) => void;
  onToggleAutoAtmosphere: (enabled: boolean) => void;
  onChangeBgConfig: (next: CustomBackgroundConfig) => void;
  onUploadWallpaperMedia: (media: UploadedWallpaperMedia) => void;
  onRemoveWallpaper: () => void;
  onToggleLocalizer: (enabled: boolean) => void;
  onToggleTasteOnly: (enabled: boolean) => void;
  onToggleAdBlock: (enabled: boolean) => void;
  onToggleHideUnavailable: (enabled: boolean) => void;
  onToggleNormalizer: (enabled: boolean) => void;
  onToggleExperimental: (enabled: boolean) => void;
  onToggleRamOpt: (enabled: boolean) => void;
  onRefreshMemory: () => void;
  onTrimNow: () => void;
}

function fmtDb(v: number): string {
  const rounded = clampDb(v);
  if (rounded > 0) return `+${rounded.toFixed(1)} dB`;
  return `${rounded.toFixed(1)} dB`;
}

export function SettingsEqualizer({
  theme,
  settings,
  nativeStatus,
  oledEnabled,
  snowEnabled,
  crossfadeSeconds,
  liquidGlassConfig,
  accentColor,
  autoAtmosphereEnabled,
  bgConfig,
  bgPreviewUrl,
  bgIsVideo,
  localizerEnabled,
  tasteOnlyMode,
  adBlockEnabled,
  hideUnavailableTracks,
  normalizerEnabled,
  experimentalModeEnabled,
  ramOptimizationEnabled,
  memStats,
  trimStatus,
  onChange,
  onToggleOled,
  onToggleSnow,
  onChangeCrossfade,
  onChangeLiquidGlassConfig,
  onChangeAccent,
  onToggleAutoAtmosphere,
  onChangeBgConfig,
  onUploadWallpaperMedia,
  onRemoveWallpaper,
  onToggleLocalizer,
  onToggleTasteOnly,
  onToggleAdBlock,
  onToggleHideUnavailable,
  onToggleNormalizer,
  onToggleExperimental,
  onToggleRamOpt,
  onRefreshMemory,
  onTrimNow,
}: SettingsEqualizerProps) {
  const [presetName, setPresetName] = useState('');
  const [activeTab, setActiveTab] = useState<SettingsTabId>('eq');

  const handleBand = (idx: number, raw: number) => {
    const nextBands = [...settings.bands];
    nextBands[idx] = clampDb(raw);
    onChange({
      ...settings,
      activePresetId: 'custom',
      bands: nextBands,
    });
  };

  const handlePreamp = (raw: number) => {
    onChange({
      ...settings,
      activePresetId: 'custom',
      preamp: clampDb(raw),
    });
  };

  const handleApplyPreset = (preset: EqualizerPreset) => {
    onChange(applyPresetToSettings(settings, preset));
  };

  const handleSaveCustom = () => {
    const name = presetName.trim();
    if (!name) return;
    const id = `user-${Date.now()}`;
    const created: EqualizerPreset = {
      id,
      name: name.slice(0, 32),
      bands: settings.bands.map(clampDb),
      preamp: clampDb(settings.preamp),
      custom: true,
    };
    onChange({
      ...settings,
      activePresetId: id,
      customPresets: [...settings.customPresets.slice(-9), created],
    });
    setPresetName('');
  };

  const handleDeleteCustom = (id: string) => {
    onChange({
      ...settings,
      activePresetId: settings.activePresetId === id ? 'custom' : settings.activePresetId,
      customPresets: settings.customPresets.filter((p) => p.id !== id),
    });
  };

  const handleReset = () => {
    onChange({
      ...DEFAULT_EQ_SETTINGS,
      enabled: settings.enabled,
      bands: [...DEFAULT_EQ_SETTINGS.bands],
      customPresets: settings.customPresets,
    });
  };

  const statusMeta =
    nativeStatus === 'connected'
      ? { label: 'Подключено к плееру SC', cls: 'ok' }
      : nativeStatus === 'cors-blocked'
        ? { label: 'Прямой режим: поток SC защищён CORS', cls: 'warn' }
        : { label: 'Активен для Моей волны и MSE-потоков', cls: '' };

  return (
    <section
      class="eq-card"
      data-theme={theme}
      data-oled={oledEnabled && theme === 'dark' ? '1' : undefined}
      data-lg={liquidGlassConfig.intensity > 0 ? '1' : undefined}
      aria-label="Эквалайзер"
    >
      <div class="eq-header">
        <div class="eq-title-group">
          <div class="eq-title-row">
            <h2 class="eq-title">Настройки ouWave</h2>
            <span class={`eq-status ${statusMeta.cls}`}>{statusMeta.label}</span>
          </div>
          <span class="eq-sub">
            Эквалайзер, жидкое стекло, фоны, русификатор, блокировщик рекламы и оптимизация памяти — всё в одном месте.
          </span>
        </div>

        {activeTab === 'eq' && (
          <label class="eq-switch">
            <span>{settings.enabled ? 'Вкл' : 'Выкл'}</span>
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) =>
                onChange({
                  ...settings,
                  enabled: (e.target as HTMLInputElement).checked,
                })
              }
            />
            <span class="eq-switch-track" />
          </label>
        )}
      </div>

      <div class="eq-tabs" role="tablist" aria-label="Разделы настроек ouWave">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'eq'}
          class={`eq-tab ${activeTab === 'eq' ? 'active' : ''}`}
          onClick={() => setActiveTab('eq')}
        >
          Эквалайзер
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'theme'}
          class={`eq-tab ${activeTab === 'theme' ? 'active' : ''}`}
          onClick={() => setActiveTab('theme')}
        >
          Оформление и стекло
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'system'}
          class={`eq-tab ${activeTab === 'system' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('system');
            onRefreshMemory();
          }}
        >
          Система и память
        </button>
      </div>

      {activeTab === 'eq' && (
        <>
      <div class="eq-presets">
        {BUILTIN_EQ_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            class={`eq-preset-btn ${settings.activePresetId === preset.id ? 'active' : ''}`}
            onClick={() => handleApplyPreset(preset)}
          >
            {preset.name}
          </button>
        ))}

        {settings.customPresets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            class={`eq-preset-btn ${settings.activePresetId === preset.id ? 'active' : ''}`}
            onClick={() => handleApplyPreset(preset)}
          >
            <span>{preset.name}</span>
            <span
              class="eq-del-x"
              title="Удалить пресет"
              onClick={(e) => {
                e.stopPropagation();
                handleDeleteCustom(preset.id);
              }}
            >
              ×
            </span>
          </button>
        ))}
      </div>

      <div class={`eq-body ${settings.enabled ? '' : 'bypassed'}`}>
        <div class="eq-sliders">
          <div class="eq-col">
            <span class="eq-db">{fmtDb(settings.preamp)}</span>
            <div class="eq-range-wrap">
              <input
                type="range"
                class="eq-range"
                min={EQ_MIN_DB}
                max={EQ_MAX_DB}
                step="0.5"
                value={clampDb(settings.preamp)}
                aria-label="Preamp"
                onInput={(e) => handlePreamp(Number((e.target as HTMLInputElement).value))}
              />
            </div>
            <span class="eq-freq">Preamp</span>
          </div>

          <div class="eq-divider" />

          {EQ_LABELS.map((label, idx) => (
            <div key={label} class="eq-col">
              <span class="eq-db">{fmtDb(settings.bands[idx] ?? 0)}</span>
              <div class="eq-range-wrap">
                <input
                  type="range"
                  class="eq-range"
                  min={EQ_MIN_DB}
                  max={EQ_MAX_DB}
                  step="0.5"
                  value={clampDb(settings.bands[idx] ?? 0)}
                  aria-label={label}
                  onInput={(e) =>
                    handleBand(idx, Number((e.target as HTMLInputElement).value))
                  }
                />
              </div>
              <span class="eq-freq">{label}</span>
            </div>
          ))}
        </div>

        <div class="eq-footer">
          <div class="eq-save-row">
            <input
              type="text"
              class="eq-input"
              placeholder="Название своего пресета…"
              value={presetName}
              maxLength={32}
              onInput={(e) => setPresetName((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveCustom();
              }}
            />
            <button type="button" class="eq-btn primary" onClick={handleSaveCustom}>
              Сохранить свой пресет
            </button>
          </div>

          <div style="display:flex;align-items:center;gap:10px;">
            <span class="eq-note">Мягкий лимитер активен (-1 dB)</span>
            <button type="button" class="eq-btn" onClick={handleReset}>
              Сбросить
            </button>
          </div>
        </div>
      </div>

      <div class="eq-extra-item" style="margin-top:12px;">
        <div class="eq-extra-text">
          <span class="eq-extra-title">Нормализатор громкости</span>
          <span class="eq-extra-desc">
            Автоматически выравнивает тихие и громкие треки до одного уровня (~ -14 dBFS)
          </span>
        </div>
        <label class="eq-switch">
          <span>{normalizerEnabled ? 'Вкл' : 'Выкл'}</span>
          <input
            type="checkbox"
            checked={normalizerEnabled}
            onChange={(e) => onToggleNormalizer((e.target as HTMLInputElement).checked)}
          />
          <span class="eq-switch-track" />
        </label>
      </div>
        </>
      )}

      {activeTab === 'theme' && (
        <>
      <div class="eq-extras" aria-label="Оформление SoundCloud">
        <div class="eq-extra-item">
          <div class="eq-extra-text">
            <span class="eq-extra-title">OLED режим</span>
            <span class="eq-extra-desc">Чистый чёрный фон (#000000) в тёмной теме</span>
          </div>
          <label class="eq-switch">
            <input
              type="checkbox"
              checked={oledEnabled}
              onChange={(e) => onToggleOled((e.target as HTMLInputElement).checked)}
            />
            <span class="eq-switch-track" />
          </label>
        </div>

        <div class="eq-extra-item">
          <div class="eq-extra-text">
            <span class="eq-extra-title">Режим снега</span>
            <span class="eq-extra-desc">Плавный снегопад поверх экрана</span>
          </div>
          <label class="eq-switch">
            <input
              type="checkbox"
              checked={snowEnabled}
              onChange={(e) => onToggleSnow((e.target as HTMLInputElement).checked)}
            />
            <span class="eq-switch-track" />
          </label>
        </div>

        <div class="eq-extra-item eq-extra-item--slider">
          <div class="eq-extra-top">
            <div class="eq-extra-text">
              <span class="eq-extra-title">Кроссфейд (Моя волна)</span>
              <span class="eq-extra-desc">Авто-сведение в конце трека; при скипе — 0.35 сек. Для родного плеера SC недоступен.</span>
            </div>
            <span class="eq-extra-val">
              {crossfadeSeconds >= 2 ? `${crossfadeSeconds} сек` : 'Выкл'}
            </span>
          </div>
          <input
            type="range"
            class="eq-hslider"
            min={0}
            max={8}
            step={1}
            value={crossfadeSeconds}
            aria-label="Длительность кроссфейда"
            onInput={(e) => {
              const raw = Number((e.target as HTMLInputElement).value);
              onChangeCrossfade(raw === 1 ? 2 : raw);
            }}
          />
        </div>
      </div>

      <LiquidGlassLab
        theme={theme}
        oledEnabled={oledEnabled}
        config={liquidGlassConfig}
        onChange={onChangeLiquidGlassConfig}
      />

      <ThemeStudio
        accentColor={accentColor}
        autoAtmosphereEnabled={autoAtmosphereEnabled}
        bgConfig={bgConfig}
        bgPreviewUrl={bgPreviewUrl}
        bgIsVideo={bgIsVideo}
        onChangeAccent={onChangeAccent}
        onToggleAutoAtmosphere={onToggleAutoAtmosphere}
        onChangeBgConfig={onChangeBgConfig}
        onUploadWallpaperMedia={onUploadWallpaperMedia}
        onRemoveWallpaper={onRemoveWallpaper}
      />
        </>
      )}

      {activeTab === 'system' && (
        <SystemSettings
          localizerEnabled={localizerEnabled}
          tasteOnlyMode={tasteOnlyMode}
          adBlockEnabled={adBlockEnabled}
          hideUnavailableTracks={hideUnavailableTracks}
          experimentalModeEnabled={experimentalModeEnabled}
          ramOptimizationEnabled={ramOptimizationEnabled}
          memStats={memStats}
          trimStatus={trimStatus}
          onToggleLocalizer={onToggleLocalizer}
          onToggleTasteOnly={onToggleTasteOnly}
          onToggleAdBlock={onToggleAdBlock}
          onToggleHideUnavailable={onToggleHideUnavailable}
          onToggleExperimental={onToggleExperimental}
          onToggleRamOpt={onToggleRamOpt}
          onRefreshMemory={onRefreshMemory}
          onTrimNow={onTrimNow}
        />
      )}
    </section>
  );
}
