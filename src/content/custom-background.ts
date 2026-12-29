import { DEFAULT_CUSTOM_BG_CONFIG } from '../shared/storage';
import type { CustomBackgroundConfig } from '../shared/types';
import { SHARED_TRANSPARENT_SELECTORS } from './auto-atmosphere';

const LAYER_ID = 'ouwave-custom-bg-layer';
const STYLE_ID = 'ouwave-custom-bg-style';

const NOISE_SVG_DATA_URL =
  'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%27180%27 height=%27180%27%3E%3Cfilter id=%27n%27%3E%3CfeTurbulence type=%27fractalNoise%27 baseFrequency=%270.85%27 numOctaves=%272%27 stitchTiles=%27stitch%27/%3E%3C/filter%3E%3Crect width=%27180%27 height=%27180%27 filter=%27url(%23n)%27 opacity=%271%27/%3E%3C/svg%3E")';

const IFRAME_TRANSPARENT_CSS = `
  html {
    color-scheme: normal !important;
  }
  html,
  html body,
  html body #navigation-shell-right-side-container,
  html body main#main,
  html body main,
  html body aside[aria-label="Track sidebar"],
  html body main > div,
  html body main > div > div:not([aria-label="Track header"]) {
    background-color: transparent !important;
    background-image: none !important;
  }
`;

function getWebiDoc(): Document | null {
  try {
    const iframe = document.querySelector<HTMLIFrameElement>(
      'iframe.webiIframeV2Layout, iframe.webiIframe',
    );
    const doc = iframe?.contentDocument;
    if (!doc || !doc.body) return null;
    if (doc.location?.pathname?.includes('/pages/standby')) return null;
    return doc;
  } catch {
    return null;
  }
}

function insertStyleAfterOled(doc: Document, css: string): void {
  let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = STYLE_ID;
  }
  if (style.textContent !== css) style.textContent = css;
  const head = doc.head || doc.documentElement;
  const lgStyle = doc.getElementById('ouwave-liquid-glass-style');
  if (lgStyle && lgStyle.parentNode === head) {
    head.insertBefore(style, lgStyle);
  } else {
    head.appendChild(style);
  }
}

const TRANSPARENT_PAGE_CSS = `
  ${SHARED_TRANSPARENT_SELECTORS} {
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
  #${LAYER_ID} .ow-bg-img,
  #${LAYER_ID} .ow-bg-video {
    position: absolute;
    inset: -24px;
    width: calc(100% + 48px);
    height: calc(100% + 48px);
    object-fit: cover;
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
  private mediaUrl = '';
  private isVideo = false;
  private visibilityBound = false;
  private iframeTimer: number | null = null;

  private handleVisibility = (): void => {
    const video = document.querySelector<HTMLVideoElement>(`#${LAYER_ID} .ow-bg-video`);
    if (!video) return;
    if (document.hidden) {
      video.pause();
    } else if (this.config.enabled && this.isVideo) {
      void video.play().catch(() => {});
    }
  };

  setState(config: CustomBackgroundConfig, mediaUrl?: string, isVideo?: boolean): void {
    this.config = { ...config };
    if (typeof mediaUrl === 'string') {
      this.mediaUrl = mediaUrl;
    }
    if (typeof isVideo === 'boolean') {
      this.isVideo = isVideo;
    }
    if (!this.visibilityBound) {
      this.visibilityBound = true;
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
    this.apply();
  }

  private removeLayer(): void {
    const layer = document.getElementById(LAYER_ID);
    if (layer) {
      const video = layer.querySelector<HTMLVideoElement>('video');
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      layer.remove();
    }
    document.getElementById(STYLE_ID)?.remove();
    getWebiDoc()?.getElementById(STYLE_ID)?.remove();
    if (this.iframeTimer !== null) {
      clearInterval(this.iframeTimer);
      this.iframeTimer = null;
    }
  }

  private apply(): void {
    const active = this.config.enabled && Boolean(this.mediaUrl);
    if (!active) {
      this.removeLayer();
      return;
    }

    insertStyleAfterOled(document, TRANSPARENT_PAGE_CSS);
    const webi = getWebiDoc();
    if (webi) insertStyleAfterOled(webi, IFRAME_TRANSPARENT_CSS);
    if (this.iframeTimer === null) {
      this.iframeTimer = window.setInterval(() => {
        if (!this.config.enabled || !this.mediaUrl) return;
        const doc = getWebiDoc();
        if (doc) insertStyleAfterOled(doc, IFRAME_TRANSPARENT_CSS);
      }, 1000);
    }

    let layer = document.getElementById(LAYER_ID) as HTMLDivElement | null;
    if (!layer) {
      layer = document.createElement('div');
      layer.id = LAYER_ID;
      layer.setAttribute('aria-hidden', 'true');
      const dim = document.createElement('div');
      dim.className = 'ow-bg-dim';
      const noise = document.createElement('div');
      noise.className = 'ow-bg-noise';
      layer.appendChild(dim);
      layer.appendChild(noise);
      (document.body || document.documentElement).prepend(layer);
    }

    const filterCss = `brightness(${this.config.brightness}%) blur(${this.config.blurPx}px) saturate(${this.config.saturation}%)`;
    const transformCss = `scale(${(this.config.scale / 100).toFixed(3)})`;

    if (this.isVideo) {
      layer.querySelector('.ow-bg-img')?.remove();
      let video = layer.querySelector<HTMLVideoElement>('.ow-bg-video');
      if (!video) {
        video = document.createElement('video');
        video.className = 'ow-bg-video';
        video.autoplay = true;
        video.loop = true;
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        layer.prepend(video);
      }
      if (video.getAttribute('src') !== this.mediaUrl) {
        video.src = this.mediaUrl;
        video.load();
      }
      video.style.filter = filterCss;
      video.style.transform = transformCss;
      if (document.hidden) {
        video.pause();
      } else {
        void video.play().catch(() => {});
      }
    } else {
      const oldVideo = layer.querySelector<HTMLVideoElement>('.ow-bg-video');
      if (oldVideo) {
        oldVideo.pause();
        oldVideo.removeAttribute('src');
        oldVideo.load();
        oldVideo.remove();
      }
      let imgEl = layer.querySelector<HTMLDivElement>('.ow-bg-img');
      if (!imgEl) {
        imgEl = document.createElement('div');
        imgEl.className = 'ow-bg-img';
        layer.prepend(imgEl);
      }
      const safeUrl = `url("${this.mediaUrl.replace(/"/g, '%22')}")`;
      if (imgEl.style.backgroundImage !== safeUrl) {
        imgEl.style.backgroundImage = safeUrl;
      }
      imgEl.style.filter = filterCss;
      imgEl.style.transform = transformCss;
    }

    const dimEl = layer.querySelector<HTMLDivElement>('.ow-bg-dim');
    const noiseEl = layer.querySelector<HTMLDivElement>('.ow-bg-noise');
    if (dimEl) {
      dimEl.style.backgroundColor = `rgba(0, 0, 0, ${(this.config.dimOpacity / 100).toFixed(3)})`;
    }
    if (noiseEl) {
      noiseEl.style.opacity = (this.config.noise / 100).toFixed(3);
    }
  }
}
