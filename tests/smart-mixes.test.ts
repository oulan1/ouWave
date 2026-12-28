import { describe, expect, it } from 'vitest';
import { selectDiscoveryTracks, selectForgottenLikes } from '../src/shared/smart-mixes';
import type { ScScoringState, ScTrack } from '../src/shared/types';

function makeTrack(id: number, artistId: number, genre = 'Electronic'): ScTrack {
  return {
    id,
    title: `Track ${id}`,
    user_id: artistId,
    user: { id: artistId, username: `Artist ${artistId}` },
    genre,
    duration: 180_000,
    policy: 'ALLOW',
    permalink_url: `https://soundcloud.com/a${artistId}/${id}`,
    playback_count: 10_000,
    likes_count: 400,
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

describe('smart mixes (Forgotten Likes & Discovery)', () => {
  it('excludes recently played session tracks and orders forgotten likes oldest-first', () => {
    const t1 = makeTrack(1, 10);
    const t2 = makeTrack(2, 11);
    const t3 = makeTrack(3, 12);
    const state: ScScoringState = {
      artistWeights: new Map(),
      genreWeights: new Map(),
      tagWeights: new Map(),
      trackHistory: new Map([
        [1, { trackId: 1, artistId: 10, genre: 'Electronic', playedAt: 5000, cooldownUntil: 0 }],
        [2, { trackId: 2, artistId: 11, genre: 'Electronic', playedAt: 1000, cooldownUntil: 0 }],
      ]),
      bannedTrackIds: new Set(),
      mutedArtistIds: new Set(),
      likedTrackIds: new Set([1, 2, 3]),
      sessionHistoryTrackIds: new Set([3]),
    };

    const res = selectForgottenLikes([t1, t2, t3], state, null, 10);
    expect(res.map((t) => t.id)).toEqual([2, 1]);
  });

  it('strictly excludes liked and session-history tracks in Discovery mode', () => {
    const liked = makeTrack(10, 1, 'House');
    const seen = makeTrack(11, 2, 'Techno');
    const fresh1 = makeTrack(12, 3, 'House');
    const fresh2 = makeTrack(13, 4, 'Ambient');
    const state: ScScoringState = {
      artistWeights: new Map(),
      genreWeights: new Map([['House', 3]]),
      tagWeights: new Map(),
      trackHistory: new Map(),
      bannedTrackIds: new Set(),
      mutedArtistIds: new Set(),
      likedTrackIds: new Set([10]),
      sessionHistoryTrackIds: new Set([11]),
    };

    const res = selectDiscoveryTracks([liked, seen, fresh1, fresh2], state, null, 10);
    const ids = res.map((t) => t.id);
    expect(ids).not.toContain(10);
    expect(ids).not.toContain(11);
    expect(ids).toContain(12);
    expect(ids).toContain(13);
  });
});
