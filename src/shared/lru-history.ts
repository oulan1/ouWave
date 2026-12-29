import type { ResolvedTrackStream, SessionHistoryItem } from './types';

export const MAX_HOT_PREVIOUS = 3;
export const STREAM_TTL_MS = 10 * 60 * 1000;

/** Signed SoundCloud media URLs expire quickly; reject stale cached entries. */
export function isStreamFresh(
  entry: ResolvedTrackStream | null | undefined,
  now = Date.now(),
  ttlMs = STREAM_TTL_MS,
): boolean {
  if (!entry || !entry.streamUrl) return false;
  if (!Number.isFinite(entry.resolvedAt) || entry.resolvedAt <= 0) return false;
  return now - entry.resolvedAt < ttlMs;
}

/**
 * Keeps strictly at most 3 resolved previous streams in RAM (no decoded audio buffers),
 * plus at most 1 preloaded next track stream.
 * Stepping further back (4th, 5th, ...) resolves a fresh stream via `fetchFreshStream(trackId)`,
 * inserts it into the hot 3-slot LRU (evicting the farthest entry), and returns it.
 */
export class HotHistoryCache {
  private hot = new Map<number, ResolvedTrackStream>(); // insertion order = LRU order
  private preloadedNext: ResolvedTrackStream | null = null;
  private readonly maxHot: number;
  private readonly fetchFreshStream: (trackId: number) => Promise<ResolvedTrackStream | null>;

  constructor(
    fetchFreshStream: (trackId: number) => Promise<ResolvedTrackStream | null>,
    maxHot = MAX_HOT_PREVIOUS,
  ) {
    this.fetchFreshStream = fetchFreshStream;
    this.maxHot = maxHot;
  }

  putPrevious(entry: ResolvedTrackStream): void {
    if (this.hot.has(entry.track.id)) {
      this.hot.delete(entry.track.id);
    }
    this.hot.set(entry.track.id, entry);

    while (this.hot.size > this.maxHot) {
      const oldestKey = this.hot.keys().next().value;
      if (oldestKey === undefined) break;
      this.hot.delete(oldestKey);
    }
  }

  getHot(trackId: number): ResolvedTrackStream | null {
    const found = this.hot.get(trackId);
    if (!found) return null;
    if (!isStreamFresh(found)) {
      this.hot.delete(trackId);
      return null;
    }
    // Refresh recency
    this.hot.delete(trackId);
    this.hot.set(trackId, found);
    return found;
  }

  hasHot(trackId: number): boolean {
    return this.hot.has(trackId);
  }

  getHotSize(): number {
    return this.hot.size;
  }

  getHotTrackIds(): number[] {
    return [...this.hot.keys()];
  }

  setPreloadedNext(entry: ResolvedTrackStream | null): void {
    this.preloadedNext = entry;
  }

  getPreloadedNext(): ResolvedTrackStream | null {
    if (this.preloadedNext && !isStreamFresh(this.preloadedNext)) {
      this.preloadedNext = null;
      return null;
    }
    return this.preloadedNext;
  }

  consumePreloadedNext(trackId?: number): ResolvedTrackStream | null {
    if (!this.preloadedNext) return null;
    if (!isStreamFresh(this.preloadedNext)) {
      this.preloadedNext = null;
      return null;
    }
    if (trackId !== undefined && this.preloadedNext.track.id !== trackId) return null;
    const item = this.preloadedNext;
    this.preloadedNext = null;
    return item;
  }

  async resolveHistoryItem(item: SessionHistoryItem): Promise<ResolvedTrackStream | null> {
    const cached = this.getHot(item.trackId);
    if (cached) return cached;

    const fresh = await this.fetchFreshStream(item.trackId);
    if (!fresh) return null;
    this.putPrevious(fresh);
    return fresh;
  }

  clear(): void {
    this.hot.clear();
    this.preloadedNext = null;
  }
}
