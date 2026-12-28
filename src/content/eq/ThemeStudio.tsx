import { useRef } from 'preact/hooks';
import { ACCENT_PRESETS, DEFAULT_CUSTOM_BG_CONFIG } from '../../shared/storage';
import type { CustomBackgroundConfig } from '../../shared/types';
import { compressWallpaperFile } from '../custom-background';

export interface ThemeStudioProps {
  accentColor: string;
  bgConfig: CustomBackgroundConfig;
  bgPreviewUrl: string;
  onChangeAccent: (color: string) => void;
  onChangeBgConfig: (next: CustomBackgroundConfig) => void;
  onUploadWallpaper: (dataUrl: string) => void;
  onRemoveWallpaper: () => void;
}

interface BgSliderSpec {
  key: 'brightness' | 'blurPx' | 'dimOpacity' | 'noise' | 'saturation' | 'scale';
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const BG_SLIDERS: BgSliderSpec[] = [
  { key: 'brightness', label: 'Яркость', min: 20, max: 160, step: 2, format: (v) => `${v}%` },
  { key: 'blurPx', label: 'Размытие', min: 0, max: 24, step: 0.5, format: (v) => `${v.toFixed(1)} px` },
  { key: 'dimOpacity', label: 'Затемнение', min: 0, max: 85, step: 1, format: (v) => `${v}%` },
  { key: 'noise', label: 'Шум / зерно', min: 0, max: 60, step: 1, format: (v) => `${v}%` },
  { key: 'saturation', label: 'Насыщенность', min: 0, max: 200, step: 2, format: (v) => `${v}%` },
  { key: 'scale', label: 'Масштаб', min: 100, max: 130, step: 1, format: (v) => `${v}%` },
];

export function ThemeStudio({
  accentColor,
  bgConfig,
  bgPreviewUrl,
  onChangeAccent,
  onChangeBgConfig,
  onUploadWallpaper,
  onRemoveWallpaper,
}: ThemeStudioProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleFile = async (file?: File | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const dataUrl = await compressWallpaperFile(file);
      onUploadWallpaper(dataUrl);
    } catch {
      // Ignore unreadable file
    }
  };

  return (
    <div class="lg-lab">
      {/* Accent Color Studio */}
      <div class="lg-lab-header">
        <div>
          <h3 class="eq-title" style="font-size:15px;">Акцентный цвет</h3>
          <span class="eq-sub">
            Заменяет фирменный оранжевый цвет SoundCloud и ouWave вообще везде
          </span>
        </div>
        <label class="ts-color-picker" title="Выбрать свой цвет">
          <input
            type="color"
            value={accentColor}
            onInput={(e) => onChangeAccent((e.target as HTMLInputElement).value)}
          />
          <span>{accentColor.toUpperCase()}</span>
        </label>
      </div>

      <div class="ts-swatches">
        {ACCENT_PRESETS.map((p) => {
          const active = accentColor.toLowerCase() === p.color.toLowerCase();
          return (
            <button
              key={p.id}
              type="button"
              class={`ts-swatch ${active ? 'active' : ''}`}
              title={p.name}
              onClick={() => onChangeAccent(p.color)}
            >
              <span class="ts-swatch-dot" style={{ background: p.color }} />
              <span>{p.name}</span>
            </button>
          );
        })}
      </div>

      {/* Custom Wallpaper Studio */}
      <div class="lg-lab-header" style="margin-top:8px;">
        <div>
          <h3 class="eq-title" style="font-size:15px;">Свой фон SoundCloud</h3>
          <span class="eq-sub">
            Загрузи фото вместо однотонного фона и настрой яркость, размытие, затемнение и шум
          </span>
        </div>
        <label class="eq-switch">
          <span>{bgConfig.enabled ? 'Вкл' : 'Выкл'}</span>
          <input
            type="checkbox"
            checked={bgConfig.enabled}
            onChange={(e) =>
              onChangeBgConfig({ ...bgConfig, enabled: (e.target as HTMLInputElement).checked })
            }
          />
          <span class="eq-switch-track" />
        </label>
      </div>

      <div class="ts-bg-row">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          style="display:none;"
          onChange={(e) => {
            const inp = e.target as HTMLInputElement;
            void handleFile(inp.files?.[0]);
            inp.value = '';
          }}
        />
        <button
          type="button"
          class="eq-btn primary"
          onClick={() => fileRef.current?.click()}
        >
          Загрузить фото
        </button>
        {bgPreviewUrl && (
          <button
            type="button"
            class="eq-btn"
            onClick={onRemoveWallpaper}
          >
            Удалить фото
          </button>
        )}
        <button
          type="button"
          class="eq-btn"
          style="margin-left:auto;"
          onClick={() =>
            onChangeBgConfig({
              ...DEFAULT_CUSTOM_BG_CONFIG,
              enabled: bgConfig.enabled,
              hasImage: bgConfig.hasImage,
            })
          }
        >
          Сбросить параметры
        </button>
      </div>

      {bgPreviewUrl && (
        <div class="ts-bg-preview">
          <div
            class="ts-bg-preview-img"
            style={{
              backgroundImage: `url("${bgPreviewUrl.replace(/"/g, '%22')}")`,
              filter: `brightness(${bgConfig.brightness}%) blur(${bgConfig.blurPx}px) saturate(${bgConfig.saturation}%)`,
              transform: `scale(${(bgConfig.scale / 100).toFixed(3)})`,
            }}
          />
          <div
            class="ts-bg-preview-dim"
            style={{ backgroundColor: `rgba(0,0,0,${(bgConfig.dimOpacity / 100).toFixed(3)})` }}
          />
          <span class="ts-bg-preview-label">Предпросмотр фона (шум: {bgConfig.noise}%)</span>
        </div>
      )}

      <div class="lg-sliders-grid">
        {BG_SLIDERS.map((s) => (
          <div key={s.key} class="eq-extra-item eq-extra-item--slider">
            <div class="eq-extra-top">
              <span class="eq-extra-title">{s.label}</span>
              <span class="eq-extra-val">{s.format(bgConfig[s.key])}</span>
            </div>
            <input
              type="range"
              class="eq-hslider"
              min={s.min}
              max={s.max}
              step={s.step}
              value={bgConfig[s.key]}
              aria-label={s.label}
              onInput={(e) =>
                onChangeBgConfig({
                  ...bgConfig,
                  [s.key]: Number((e.target as HTMLInputElement).value),
                })
              }
            />
          </div>
        ))}
      </div>
    </div>
  );
}
