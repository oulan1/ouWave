import { putCachedArtwork } from './db';
import type { CachedArtworkRecord } from './types';

const THUMB_SIZE = 128;
const JPEG_QUALITY = 0.8;

const memoryCache = new Map<number, CachedArtworkRecord>();
const attemptedKeys = new Set<string>();
const inFlightTrackIds = new Set<number>();
const listeners = new Set<(record: CachedArtworkRecord) => void>();

function notify(record: CachedArtworkRecord): void {
  for (const cb of listeners) {
    try {
      cb(record);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeArtworkCached(cb: (record: CachedArtworkRecord) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getMemoryCachedArtwork(trackId: number): CachedArtworkRecord | undefined {
  return memoryCache.get(trackId);
}

export function hydrateArtworkCache(map: Map<number, CachedArtworkRecord>): void {
  for (const [trackId, rec] of map) {
    const existing = memoryCache.get(trackId);
    if (!existing || (!existing.dataUrl && rec.dataUrl)) {
      memoryCache.set(trackId, rec);
    }
  }
}

export function notifyArtworkEvicted(trackIds: number[]): void {
  for (const id of trackIds) {
    memoryCache.delete(id);
    inFlightTrackIds.delete(id);
  }
  for (const key of Array.from(attemptedKeys)) {
    const sep = key.indexOf('|');
    if (sep > 0) {
      const id = Number(key.slice(0, sep));
      if (trackIds.includes(id)) attemptedKeys.delete(key);
    }
  }
}

export function clearArtworkMemoryCache(): void {
  memoryCache.clear();
  attemptedKeys.clear();
  inFlightTrackIds.clear();
}

function drawSquareToDataUrl(
  source: CanvasImageSource,
  width: number,
  height: number,
): string | null {
  try {
    if (!width || !height) return null;
    const canvas = document.createElement('canvas');
    canvas.width = THUMB_SIZE;
    canvas.height = THUMB_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const side = Math.min(width, height);
    const sx = (width - side) / 2;
    const sy = (height - side) / 2;
    ctx.drawImage(source, sx, sy, side, side, 0, 0, THUMB_SIZE, THUMB_SIZE);
    const url = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    return url.startsWith('data:image/') ? url : null;
  } catch {
    return null;
  }
}

async function encodeBlobToDataUrl(blob: Blob): Promise<string | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      const dataUrl = drawSquareToDataUrl(bitmap, bitmap.width, bitmap.height);
      bitmap.close?.();
      if (dataUrl) return dataUrl;
    } catch {
      // fall through
    }
  }
  // Fallback for small blobs if createImageBitmap failed or isn't supported
  if (blob.size > 0 && blob.size <= 64 * 1024 && typeof FileReader !== 'undefined') {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : null;
        resolve(res && res.startsWith('data:image/') ? res : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  }
  return null;
}

async function fetchAsDataUrl(url: string): Promise<string | null> {
  try {
    // force-cache reads straight from browser HTTP cache when <img> just loaded
    const res = await fetch(url, { cache: 'force-cache', mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    return encodeBlobToDataUrl(blob);
  } catch {
    return null;
  }
}

/**
 * Persists a successfully displayed cover into IndexedDB `artwork_cache` (compact 128x128 JPEG)
 * so it stays available in «История волны» even offline or across CDN drops, and is freed when
 * the track leaves the 200-item session history window.
 */
export async function captureArtworkToCache(
  trackId: number,
  imgEl?: HTMLImageElement | null,
  sourceUrl?: string,
): Promise<CachedArtworkRecord | null> {
  if (!trackId) return null;
  const rawUrl = (sourceUrl || imgEl?.currentSrc || imgEl?.src || '').trim();
  if (!rawUrl || rawUrl.startsWith('data:')) return memoryCache.get(trackId) ?? null;

  const existing = memoryCache.get(trackId);
  if (existing?.dataUrl && existing.resolvedUrl === rawUrl) return existing;

  const attemptKey = `${trackId}|${rawUrl}`;
  if (attemptedKeys.has(attemptKey) || inFlightTrackIds.has(trackId)) {
    return existing ?? null;
  }
  attemptedKeys.add(attemptKey);
  inFlightTrackIds.add(trackId);

  try {
    let dataUrl: string | null = null;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      dataUrl = drawSquareToDataUrl(imgEl, imgEl.naturalWidth, imgEl.naturalHeight);
    }
    if (!dataUrl) {
      dataUrl = await fetchAsDataUrl(rawUrl);
    }

    const record: CachedArtworkRecord = {
      trackId,
      dataUrl: dataUrl ?? '',
      resolvedUrl: rawUrl,
      cachedAt: Date.now(),
    };
    // Only overwrite existing record if we got real pixels or had no record yet
    if (dataUrl || !existing) {
      memoryCache.set(trackId, record);
      await putCachedArtwork(record).catch(() => {});
      notify(record);
      return record;
    }
    return existing;
  } finally {
    inFlightTrackIds.delete(trackId);
  }
}
