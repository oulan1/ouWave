import { DEFAULT_CUSTOM_BG_CONFIG } from '../shared/storage';
import type { CustomBackgroundConfig } from '../shared/types';

const LAYER_ID = 'ouwave-custom-bg-layer';
const STYLE_ID = 'ouwave-custom-bg-style';

const NOISE_SVG_DATA_URL =
  'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%27180%27 height=%27180%27%3E%3Cfilter id=%27n%27%3E%3CfeTurbulence type=%27fractalNoise%27 baseFrequency=%270.85%27 numOctaves=%272%27 stitchTiles=%27stitch%27/%3E%3C/filter%3E%3Crect width=%27180%27 height=%27180%27 filter=%27url(%23n)%27 opacity=%271%27/%3E%3C/svg%3E")';

const TRANSPARENT_PAGE_CSS = `
  html,
  body,
  #app,
  #content,
  .l-container,
  .l-main,
  .l-fluid-fixed,
  .l-inner-fullwidth,
  .l-collection,
  .collection,
  .collection__section,
  .discover__main,
  .discover__section,
  .stream,
  .stream__main,
  .streamSidebar,
  .l-sidebar-right,
  .settingsPage,
  .sc-background-light,
  .sc-background-dark,
  .mixedSelectionModule,
  main,
  aside {
    background-color: transparent !important;
    background-image: none !important;
  }

  #${LAYER_ID} {
    position: fixed;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    overflow: hidden;
  }
  #${LAYER_ID} .ow-bg-img {
    position: absolute;
    inset: -24px;
    background-position: center;
    background-size: cover;
    background-repeat: no-repeat;
    transform-origin: center;
    will-change: filter, transform;
  }
  #${LAYER_ID} .ow-bg-dim {
    position: absolute;
    inset: 0;
  }
  #${LAYER_ID} .ow-bg-noise {
    position: absolute;
    inset: 0;
    background-image: ${NOISE_SVG_DATA_URL};
    background-repeat: repeat;
    mix-blend-mode: overlay;
  }
`;

/**
 * Downscales an uploaded wallpaper cleanly (max 1920px wide, JPEG 0.85) so IndexedDB stays fast.
 */
export async function compressWallpaperFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  if (file.type === 'image/gif' || file.size <= 350 * 1024) return dataUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 1920;
      const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Renders the user's custom uploaded wallpaper behind SoundCloud with real-time
 * brightness, blur, saturation, scale, dim scrim, and SVG film-grain noise controls.
 */
export class CustomBackgroundController {
  private config: CustomBackgroundConfig = { ...DEFAULT_CUSTOM_BG_CONFIG };
  private dataUrl = '';

  setState(config: CustomBackgroundConfig, dataUrl?: string): void {
    this.config = { ...config };
    if (typeof dataUrl === 'string') {
      this.dataUrl = dataUrl;
    }
    this.apply();
  }

  private apply(): void {
    const active = this.config.enabled && Boolean(this.dataUrl);
    if (!active) {
      document.getElementById(LAYER_ID)?.remove();
      document.getElementById(STYLE_ID)?.remove();
      return;
    }

    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = TRANSPARENT_PAGE_CSS;
    }
    // Keep custom wallpaper transparency above OLED's solid #000 page backgrounds
    (document.head || document.documentElement).appendChild(style);

    let layer = document.getElementById(LAYER_ID) as HTMLDivElement | null;
    if (!layer) {
      layer = document.createElement('div');
      layer.id = LAYER_ID;
      layer.setAttribute('aria-hidden', 'true');
      const img = document.createElement('div');
      img.className = 'ow-bg-img';
      const dim = document.createElement('div');
      dim.className = 'ow-bg-dim';
      const noise = document.createElement('div');
      noise.className = 'ow-bg-noise';
      layer.appendChild(img);
      layer.appendChild(dim);
      layer.appendChild(noise);
      (document.body || document.documentElement).prepend(layer);
    }

    const imgEl = layer.querySelector<HTMLDivElement>('.ow-bg-img');
    const dimEl = layer.querySelector<HTMLDivElement>('.ow-bg-dim');
    const noiseEl = layer.querySelector<HTMLDivElement>('.ow-bg-noise');

    if (imgEl) {
      const safeUrl = `url("${this.dataUrl.replace(/"/g, '%22')}")`;
      if (imgEl.style.backgroundImage !== safeUrl) {
        imgEl.style.backgroundImage = safeUrl;
      }
      imgEl.style.filter = `brightness(${this.config.brightness}%) blur(${this.config.blurPx}px) saturate(${this.config.saturation}%)`;
      imgEl.style.transform = `scale(${(this.config.scale / 100).toFixed(3)})`;
    }
    if (dimEl) {
      dimEl.style.backgroundColor = `rgba(0, 0, 0, ${(this.config.dimOpacity / 100).toFixed(3)})`;
    }
    if (noiseEl) {
      noiseEl.style.opacity = (this.config.noise / 100).toFixed(3);
    }
  }
}
