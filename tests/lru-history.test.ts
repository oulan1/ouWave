import { describe, expect, it, vi } from 'vitest';
import { HotHistoryCache } from '../src/shared/lru-history';
import type { ResolvedTrackStream, SessionHistoryItem } from '../src/shared/types';

function makeStream(id: number): ResolvedTrackStream {
  return {
    track: {
      id,
      title: `Track ${id}`,
      user_id: id * 10,
      user: { id: id * 10, username: `Artist ${id}` },
      duration: 180_000,
      permalink_url: `https://soundcloud.com/a/t${id}`,
    },
    streamUrl: `https://stream.example.com/${id}.m3u8`,
    protocol: 'hls',
    resolvedAt: Date.now(),
  };
}

function makeHistoryItem(id: number): SessionHistoryItem {
  return {
    trackId: id,
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    artistId: id * 10,
    artworkUrl: '',
    permalinkUrl: `https://soundcloud.com/a/t${id}`,
    artistUrl: '',
    duration: 180_000,
    playedAt: id * 1000,
  };
}

describe('HotHistoryCache (3-slot LRU)', () => {
  it('holds strictly at most 3 previous streams in memory and refetches the 4th by trackId', async () => {
    const loader = vi.fn(async (trackId: number) => makeStream(trackId));
    const cache = new HotHistoryCache(loader, 3);

    cache.putPrevious(makeStream(1));
    cache.putPrevious(makeStream(2));
    cache.putPrevious(makeStream(3));
    cache.putPrevious(makeStream(4)); // evicts track 1

    expect(cache.getHotSize()).toBe(3);
    expect(cache.hasHot(1)).toBe(false);
    expect(cache.hasHot(2)).toBe(true);
    expect(cache.hasHot(3)).toBe(true);
    expect(cache.hasHot(4)).toBe(true);

    // Hot entries do NOT invoke loader
    const hit = await cache.resolveHistoryItem(makeHistoryItem(4));
    expect(hit?.track.id).toBe(4);
    expect(loader).not.toHaveBeenCalled();

    // Stepping back to 4th track (id 1, evicted) calls loader by trackId
    const refetched = await cache.resolveHistoryItem(makeHistoryItem(1));
    expect(loader).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledWith(1);
    expect(refetched?.track.id).toBe(1);
    expect(cache.getHotSize()).toBe(3);
    expect(cache.hasHot(1)).toBe(true);
  });
});
