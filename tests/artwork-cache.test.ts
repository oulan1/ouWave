import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearSessionHistory,
  getAllCachedArtworks,
  getCachedArtwork,
  MAX_SESSION_HISTORY,
  pushSessionHistory,
  putCachedArtwork,
  resetAllWaveData,
  resetDbConnectionForTests,
} from '../src/shared/db';
import type { SessionHistoryItem } from '../src/shared/types';

function makeItem(trackId: number, playedAt: number): SessionHistoryItem {
  return {
    trackId,
    title: `Track ${trackId}`,
    artist: `Artist ${trackId}`,
    artistId: trackId,
    artworkUrl: `https://i1.sndcdn.com/artworks-${trackId}-large.jpg`,
    permalinkUrl: `https://soundcloud.com/a/${trackId}`,
    artistUrl: `https://soundcloud.com/a`,
    duration: 180_000,
    playedAt,
    genre: 'Electronic',
  };
}

describe('artwork cache lifecycle with 200-track session history', () => {
  beforeEach(async () => {
    resetDbConnectionForTests();
    await resetAllWaveData();
  });

  it('stores covers and evicts a cover once its track leaves the 200-track window', async () => {
    for (let i = 1; i <= MAX_SESSION_HISTORY; i++) {
      await pushSessionHistory(makeItem(i, i * 1000));
    }
    await putCachedArtwork({
      trackId: 1,
      dataUrl: 'data:image/jpeg;base64,AAA=',
      resolvedUrl: 'https://i1.sndcdn.com/artworks-1-large.jpg',
      cachedAt: 1000,
    });
    await putCachedArtwork({
      trackId: 2,
      dataUrl: 'data:image/jpeg;base64,BBB=',
      resolvedUrl: 'https://i1.sndcdn.com/artworks-2-large.jpg',
      cachedAt: 2000,
    });

    expect((await getCachedArtwork(1))?.dataUrl).toBe('data:image/jpeg;base64,AAA=');

    // Pushing track 201 evicts track 1 (oldest) and frees its cover
    const evicted1 = await pushSessionHistory(makeItem(201, 201_000));
    expect(evicted1).toEqual([1]);
    expect(await getCachedArtwork(1)).toBeUndefined();
    expect((await getCachedArtwork(2))?.dataUrl).toBe('data:image/jpeg;base64,BBB=');
  });

  it('keeps cached artwork when an older duplicate entry is evicted but a newer one remains', async () => {
    await pushSessionHistory(makeItem(77, 1000));
    await putCachedArtwork({
      trackId: 77,
      dataUrl: 'data:image/jpeg;base64,DUP=',
      cachedAt: 1000,
    });
    // Fill remaining 199 slots including a newer play of track 77
    for (let i = 2; i <= MAX_SESSION_HISTORY; i++) {
      await pushSessionHistory(makeItem(i === 50 ? 77 : i + 1000, i * 1000));
    }

    const evicted = await pushSessionHistory(makeItem(9999, 999_000));
    expect(evicted).toEqual([]);
    expect((await getCachedArtwork(77))?.dataUrl).toBe('data:image/jpeg;base64,DUP=');
  });

  it('clears artwork_cache when session history is cleared', async () => {
    await putCachedArtwork({
      trackId: 42,
      dataUrl: 'data:image/jpeg;base64,XYZ=',
      cachedAt: 5000,
    });
    expect((await getAllCachedArtworks()).size).toBe(1);

    await clearSessionHistory();
    expect((await getAllCachedArtworks()).size).toBe(0);
  });
});
