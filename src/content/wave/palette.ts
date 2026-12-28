export interface WavePalette {
  primary: string;
  secondary: string;
  accent: string;
}

export const DEFAULT_SC_PALETTE: WavePalette = {
  primary: '#ff5500',
  secondary: '#ff8800',
  accent: '#cc3d00',
};

const paletteCache = new Map<string, WavePalette>();

function clampChannel(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clampChannel(r), clampChannel(g), clampChannel(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

export async function extractArtworkPalette(url?: string | null): Promise<WavePalette> {
  if (!url) return DEFAULT_SC_PALETTE;
  const cached = paletteCache.get(url);
  if (cached) return cached;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    const timeout = window.setTimeout(() => resolve(DEFAULT_SC_PALETTE), 3000);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const size = 16;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(DEFAULT_SC_PALETTE);
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        let bestSat = -1;
        let bestRgb: [number, number, number] = [255, 85, 0];
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 128) continue;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (max + min) / 510;
          if (lum > 0.14 && lum < 0.88) {
            rSum += r;
            gSum += g;
            bSum += b;
            count += 1;
            if (sat > bestSat) {
              bestSat = sat;
              bestRgb = [r, g, b];
            }
          }
        }

        const primary = rgbToHex(...bestRgb);
        const secondary =
          count > 0
            ? rgbToHex(rSum / count, gSum / count, bSum / count)
            : DEFAULT_SC_PALETTE.secondary;
        const palette: WavePalette = {
          primary,
          secondary,
          accent: DEFAULT_SC_PALETTE.primary,
        };
        if (paletteCache.size > 40) {
          const oldest = paletteCache.keys().next().value;
          if (oldest) paletteCache.delete(oldest);
        }
        paletteCache.set(url, palette);
        resolve(palette);
      } catch {
        resolve(DEFAULT_SC_PALETTE);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(DEFAULT_SC_PALETTE);
    };

    img.src = url;
  });
}
