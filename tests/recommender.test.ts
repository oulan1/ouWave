import { describe, expect, it } from 'vitest';
import {
  buildWaveQueue,
  createEmptySessionContext,
  recordSessionFeedback,
  scoreCandidateTrack,
} from '../src/shared/recommender';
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

  it('pivots away from skipped genres within the current session without altering permanent weights', () => {
    const techno = makeTrack(101, 10, 'Techno');
    const ambient = makeTrack(102, 20, 'Ambient');
    const state: ScScoringState = {
      artistWeights: new Map(),
      genreWeights: new Map([
        ['Techno', 2],
        ['Ambient', 2],
      ]),
      tagWeights: new Map(),
      trackHistory: new Map(),
      bannedTrackIds: new Set(),
      mutedArtistIds: new Set(),
      likedTrackIds: new Set(),
      sessionHistoryTrackIds: new Set(),
    };
    const ctx = createEmptySessionContext();
    recordSessionFeedback(ctx, techno, 'skip_early');
    recordSessionFeedback(ctx, techno, 'skip_mid');
    recordSessionFeedback(ctx, ambient, 'finished');

    const technoScore = scoreCandidateTrack(techno, state, DEFAULT_WAVE_FILTERS, ctx);
    const ambientScore = scoreCandidateTrack(ambient, state, DEFAULT_WAVE_FILTERS, ctx);

    expect(ambientScore).toBeGreaterThan(technoScore);
    // Permanent weights untouched!
    expect(state.genreWeights.get('Techno')).toBe(2);
    expect(state.genreWeights.get('Ambient')).toBe(2);
  });

  it('boosts /related tracks, fresh releases, and unfamiliar artists in liked genres', () => {
    const now = Date.parse('2026-12-29T00:00:00Z');
    const chartOld = { ...makeTrack(201, 50, 'Indie'), created_at: '2024-01-01T00:00:00Z' };
    const relatedFresh = {
      ...makeTrack(202, 51, 'Indie'),
      created_at: '2026-12-15T00:00:00Z',
    };
    const state: ScScoringState = {
      artistWeights: new Map([[50, 0]]),
      genreWeights: new Map([['Indie', 4]]),
      tagWeights: new Map(),
      trackHistory: new Map(),
      bannedTrackIds: new Set(),
      mutedArtistIds: new Set(),
      likedTrackIds: new Set(),
      sessionHistoryTrackIds: new Set(),
    };
    const ctx = createEmptySessionContext();
    ctx.relatedTrackIds.add(202);

    const oldScore = scoreCandidateTrack(chartOld, state, DEFAULT_WAVE_FILTERS, ctx, now);
    const freshScore = scoreCandidateTrack(relatedFresh, state, DEFAULT_WAVE_FILTERS, ctx, now);
    expect(freshScore).toBeGreaterThan(oldScore + 1.0);
  });
});
