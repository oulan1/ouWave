import { useRef, useState } from 'preact/hooks';
import { ACCENT_PRESETS, DEFAULT_CUSTOM_BG_CONFIG } from '../../shared/storage';
import type { CustomBackgroundConfig } from '../../shared/types';
import { compressWallpaperFile } from '../custom-background';

const MAX_VIDEO_BYTES = 40 * 1024 * 1024;

export interface UploadedWallpaperMedia {
  blob?: Blob;
  dataUrl?: string;
  mimeType: string;
  isVideo: boolean;
}

export interface ThemeStudioProps {
  accentColor: string;
  autoAtmosphereEnabled: boolean;
  bgConfig: CustomBackgroundConfig;
  bgPreviewUrl: string;
  bgIsVideo: boolean;
  onChangeAccent: (color: string) => void;
  onToggleAutoAtmosphere: (enabled: boolean) => void;
  onChangeBgConfig: (next: CustomBackgroundConfig) => void;
  onUploadWallpaperMedia: (media: UploadedWallpaperMedia) => void;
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
  autoAtmosphereEnabled,
  bgConfig,
  bgPreviewUrl,
  bgIsVideo,
  onChangeAccent,
  onToggleAutoAtmosphere,
  onChangeBgConfig,
  onUploadWallpaperMedia,
  onRemoveWallpaper,
}: ThemeStudioProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState('');

  const handleFile = async (file?: File | null) => {
    setUploadError('');
    if (!file) return;

    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    if (!isVideo && !isImage) {
      setUploadError('Поддерживаются изображения (.png, .jpg, .webp, .gif) и видео (.mp4, .webm).');
      return;
    }

    if (isVideo) {
      if (file.size > MAX_VIDEO_BYTES) {
        setUploadError('Видео слишком большое — максимум 40 МБ.');
        return;
      }
      onUploadWallpaperMedia({
        blob: file,
        mimeType: file.type || 'video/mp4',
        isVideo: true,
      });
      return;
    }

    try {
      if (file.type === 'image/gif') {
        onUploadWallpaperMedia({
          blob: file,
          mimeType: 'image/gif',
          isVideo: false,
        });
        return;
      }
      const dataUrl = await compressWallpaperFile(file);
      onUploadWallpaperMedia({
        dataUrl,
        mimeType: 'image/jpeg',
        isVideo: false,
      });
    } catch {
      setUploadError('Не удалось прочитать файл.');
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

      {/* Dynamic Ambient Atmosphere (Apple Music style) */}
      <div class="lg-lab-header" style="margin-top:8px;">
        <div>
          <h3 class="eq-title" style="font-size:15px;">Автоцвет фона под трек</h3>
          <span class="eq-sub">
            Вся страница SoundCloud мягко перекрашивается под обложку текущего трека (поверх Liquid Glass). По умолчанию выкл.
          </span>
        </div>
        <label class="eq-switch">
          <span>{autoAtmosphereEnabled ? 'Вкл' : 'Выкл'}</span>
          <input
            type="checkbox"
            checked={autoAtmosphereEnabled}
            onChange={(e) => onToggleAutoAtmosphere((e.target as HTMLInputElement).checked)}
          />
          <span class="eq-switch-track" />
        </label>
      </div>

      {/* Custom Wallpaper Studio */}
      <div class="lg-lab-header" style="margin-top:8px;">
        <div>
          <h3 class="eq-title" style="font-size:15px;">Свой фон SoundCloud</h3>
          <span class="eq-sub">
            Фото, GIF или анимированные обои (.mp4 / .webm до 40 МБ) с настройкой яркости, размытия, затемнения и шума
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
          accept="image/*,video/mp4,video/webm"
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
          Загрузить фото / видео
        </button>
        {bgPreviewUrl && (
          <button
            type="button"
            class="eq-btn"
            onClick={onRemoveWallpaper}
          >
            Удалить фон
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
              mediaType: bgConfig.mediaType,
            })
          }
        >
          Сбросить параметры
        </button>
      </div>

      {uploadError && <span class="ts-bg-error">{uploadError}</span>}

      {bgPreviewUrl && (
        <div class="ts-bg-preview">
          {bgIsVideo ? (
            <video
              class="ts-bg-preview-video"
              src={bgPreviewUrl}
              autoplay
              loop
              muted
              playsInline
              style={{
                filter: `brightness(${bgConfig.brightness}%) blur(${bgConfig.blurPx}px) saturate(${bgConfig.saturation}%)`,
                transform: `scale(${(bgConfig.scale / 100).toFixed(3)})`,
              }}
            />
          ) : (
            <div
              class="ts-bg-preview-img"
              style={{
                backgroundImage: `url("${bgPreviewUrl.replace(/"/g, '%22')}")`,
                filter: `brightness(${bgConfig.brightness}%) blur(${bgConfig.blurPx}px) saturate(${bgConfig.saturation}%)`,
                transform: `scale(${(bgConfig.scale / 100).toFixed(3)})`,
              }}
            />
          )}
          <div
            class="ts-bg-preview-dim"
            style={{ backgroundColor: `rgba(0,0,0,${(bgConfig.dimOpacity / 100).toFixed(3)})` }}
          />
          <span class="ts-bg-preview-label">
            Предпросмотр {bgIsVideo ? 'видео-фона' : 'фона'} (шум: {bgConfig.noise}%)
          </span>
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
