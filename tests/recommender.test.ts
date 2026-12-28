import { describe, expect, it } from 'vitest';
import { buildWaveQueue } from '../src/shared/recommender';
import {
  DEFAULT_WAVE_FILTERS,
  type ScScoringState,
  type ScTrack,
} from '../src/shared/types';

function makeTrack(id: number, artistId: number, genre: string): ScTrack {
  return {
    id,
    title: `Track ${id}`,
    user_id: artistId,
    user: { id: artistId, username: `Artist ${artistId}` },
    genre,
    duration: 180_000,
    policy: 'ALLOW',
    permalink_url: `https://soundcloud.com/a${artistId}/t${id}`,
    playback_count: 5000,
    likes_count: 300,
    media: {
      transcodings: [
        {
          url: `https://api-v2.soundcloud.com/media/${id}/hls`,
          snipped: false,
          format: { protocol: 'hls', mime_type: 'audio/mp4' },
        },
      ],
    },
  };
}

describe('recommender anti-looping', () => {
  it('keeps a +100 weighted artist separated by at least 7 tracks and never puts >2 same-genre tracks consecutively', () => {
    const candidates: ScTrack[] = [];
    let id = 1;

    // 10 tracks from dominant artist 1 (weight +100) all in Techno
    for (let i = 0; i < 10; i += 1) {
      candidates.push(makeTrack(id++, 1, 'Techno'));
    }
    // 12 tracks from 12 other Techno artists (risk of >2 same genre in a row!)
    for (let a = 2; a <= 13; a += 1) {
      candidates.push(makeTrack(id++, a, 'Techno'));
    }
    // 12 tracks across House, Ambient, Electronic
    const otherGenres = ['House', 'Ambient', 'Electronic', 'Deep House'];
    for (let a = 20; a <= 35; a += 1) {
      candidates.push(makeTrack(id++, a, otherGenres[a % otherGenres.length]));
    }

    const state: ScScoringState = {
      artistWeights: new Map([[1, 100]]),
      genreWeights: new Map([['Techno', 50]]),
      tagWeights: new Map(),
      trackHistory: new Map(),
      bannedTrackIds: new Set(),
      mutedArtistIds: new Set(),
      likedTrackIds: new Set(),
      sessionHistoryTrackIds: new Set(),
    };

    const queue = buildWaveQueue({
      candidates,
      currentUserId: null,
      filters: DEFAULT_WAVE_FILTERS,
      state,
      queueSize: 20,
      rng: () => 0.5,
    });

    expect(queue.length).toBeGreaterThanOrEqual(15);

    // Check artist repeat gap >= 7
    const lastSeen = new Map<number, number>();
    for (let i = 0; i < queue.length; i += 1) {
      const aid = queue[i].user_id;
      if (lastSeen.has(aid)) {
        expect(i - lastSeen.get(aid)!).toBeGreaterThanOrEqual(7);
      }
      lastSeen.set(aid, i);
    }

    // Check max 2 consecutive tracks of same genre
    for (let i = 2; i < queue.length; i += 1) {
      const g0 = queue[i - 2].genre;
      const g1 = queue[i - 1].genre;
      const g2 = queue[i].genre;
      expect(g0 === g1 && g1 === g2).toBe(false);
    }
  });
});
