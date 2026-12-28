import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearLyricsCache,
  getCachedLyrics,
  MAX_LYRICS_CACHE,
  NEGATIVE_LYRICS_TTL_MS,
  putCachedLyrics,
  resetDbConnectionForTests,
} from '../src/shared/db';
import type { ParsedLyrics } from '../src/shared/lyrics';

function makeLyrics(title: string): ParsedLyrics {
  return {
    mode: 'line',
    trackName: title,
    artistName: 'Artist',
    lines: [{ time: 1, text: `Line from ${title}` }],
  };
}

describe('IndexedDB LRCLIB lyrics cache (DB v4)', () => {
  beforeEach(async () => {
    resetDbConnectionForTests();
    await clearLyricsCache();
  });

  it('caches found lyrics permanently and expires negative misses after 7 days', async () => {
    const t0 = 1_000_000;
    await putCachedLyrics('a|song|120', makeLyrics('Song'), t0);
    await putCachedLyrics('a|missing|120', null, t0);

    const hitFound = await getCachedLyrics('a|song|120', t0 + NEGATIVE_LYRICS_TTL_MS * 10);
    expect(hitFound.hit).toBe(true);
    expect(hitFound.value?.trackName).toBe('Song');

    const hitMiss = await getCachedLyrics('a|missing|120', t0 + 1000);
    expect(hitMiss.hit).toBe(true);
    expect(hitMiss.value).toBeNull();

    const expiredMiss = await getCachedLyrics('a|missing|120', t0 + NEGATIVE_LYRICS_TTL_MS + 1);
    expect(expiredMiss.hit).toBe(false);
  });

  it('evicts the least recently accessed entry beyond 300 cached tracks', async () => {
    for (let i = 1; i <= MAX_LYRICS_CACHE; i += 1) {
      await putCachedLyrics(`k|${i}|100`, makeLyrics(`T${i}`), i * 10);
    }
    // Touch track 1 so track 2 becomes the oldest LRU entry
    await getCachedLyrics('k|1|100', 999_999);
    await putCachedLyrics('k|301|100', makeLyrics('T301'), 1_000_000);

    expect((await getCachedLyrics('k|1|100', 1_000_001)).hit).toBe(true);
    expect((await getCachedLyrics('k|2|100', 1_000_001)).hit).toBe(false);
    expect((await getCachedLyrics('k|301|100', 1_000_001)).hit).toBe(true);
  });
});
