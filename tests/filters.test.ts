import { describe, expect, it } from 'vitest';
import {
  classifyTrackLanguage,
  filterCandidates,
  isNicheTrack,
} from '../src/shared/filters';
import { isDisplayableGenre, normalizeGenre } from '../src/shared/genres';
import {
  DEFAULT_WAVE_FILTERS,
  type ScScoringState,
  type ScTrack,
} from '../src/shared/types';

function makeTrack(overrides: Partial<ScTrack> = {}): ScTrack {
  return {
    id: overrides.id ?? 1,
    title: overrides.title ?? 'Midnight Drive',
    user_id: overrides.user_id ?? 100,
    user: overrides.user ?? { id: overrides.user_id ?? 100, username: 'ArtistX' },
    genre: overrides.genre ?? 'Electronic',
    tag_list: overrides.tag_list ?? '',
    duration: overrides.duration ?? 180_000,
    policy: overrides.policy ?? 'ALLOW',
    permalink_url: overrides.permalink_url ?? 'https://soundcloud.com/a/b',
    playback_count: overrides.playback_count ?? 10_000,
    likes_count: overrides.likes_count ?? 500,
    media: overrides.media ?? {
      transcodings: [
        {
          url: 'https://api-v2.soundcloud.com/media/1/stream/hls',
          snipped: false,
          preset: 'aac_160k',
          format: { protocol: 'hls', mime_type: 'audio/mp4' },
        },
      ],
    },
  };
}

function emptyState(): ScScoringState {
  return {
    artistWeights: new Map(),
    genreWeights: new Map(),
    tagWeights: new Map(),
    trackHistory: new Map(),
    bannedTrackIds: new Set(),
    mutedArtistIds: new Set(),
    likedTrackIds: new Set(),
    sessionHistoryTrackIds: new Set(),
  };
}

describe('filters', () => {
  it('drops own tracks, SNIP tracks, BLOCK tracks, snipped-only transcodings, and out-of-range durations', () => {
    const candidates = [
      makeTrack({ id: 1, user_id: 42 }), // own track -> drop
      makeTrack({ id: 2, policy: 'SNIP' }), // snip -> drop
      makeTrack({
        id: 3,
        media: {
          transcodings: [
            {
              url: 'https://example.com/snip',
              snipped: true,
              format: { protocol: 'hls', mime_type: 'audio/mp4' },
            },
          ],
        },
      }), // snipped-only -> drop
      makeTrack({ id: 4, duration: 25_000 }), // <35s -> drop
      makeTrack({ id: 5, duration: 650_000 }), // >10m -> drop
      makeTrack({ id: 6, user_id: 999, duration: 180_000 }), // valid
      makeTrack({ id: 7, policy: 'BLOCK' }), // geo/license blocked -> drop
    ];

    const out = filterCandidates(candidates, {
      currentUserId: 42,
      filters: DEFAULT_WAVE_FILTERS,
      state: emptyState(),
    });
    expect(out.map((t) => t.id)).toEqual([6]);
  });

  it('enforces exact Niche thresholds (10k/500 passes; 10k/50 and 500k/50k rejected)', () => {
    const pass = makeTrack({ id: 1, playback_count: 10_000, likes_count: 500 });
    const lowRatio = makeTrack({ id: 2, playback_count: 10_000, likes_count: 50 });
    const tooPopular = makeTrack({ id: 3, playback_count: 500_000, likes_count: 50_000 });

    expect(isNicheTrack(pass)).toBe(true);
    expect(isNicheTrack(lowRatio)).toBe(false);
    expect(isNicheTrack(tooPopular)).toBe(false);

    const out = filterCandidates([pass, lowRatio, tooPopular], {
      currentUserId: null,
      filters: { ...DEFAULT_WAVE_FILTERS, mood: 'niche' },
      state: emptyState(),
    });
    expect(out.map((t) => t.id)).toEqual([1]);
  });

  it('classifies Russian, Foreign, and Instrumental tracks heuristically', () => {
    expect(classifyTrackLanguage(makeTrack({ title: 'Ночной дождь', genre: 'Pop' }))).toBe('ru');
    expect(classifyTrackLanguage(makeTrack({ title: 'Dark Waves', genre: 'Electronic' }))).toBe(
      'foreign',
    );
    expect(classifyTrackLanguage(makeTrack({ title: 'Rainy Day', genre: 'Ambient' }))).toBe(
      'instrumental',
    );
    expect(
      classifyTrackLanguage(makeTrack({ title: 'Phonk type beat', genre: 'Hip-hop & Rap' })),
    ).toBe('instrumental');
  });

  it('never emits Other for unknown/empty genres and infers genre from tag_list', () => {
    expect(normalizeGenre('')).toBe('');
    expect(normalizeGenre('Other')).toBe('');
    expect(normalizeGenre('', 'phonk drift dark')).toBe('Hip-hop & Rap');
    expect(normalizeGenre('Other', 'deep house sunset')).toBe('Deep House');
    expect(isDisplayableGenre('Other')).toBe(false);
    expect(isDisplayableGenre('')).toBe(false);
    expect(isDisplayableGenre('Electronic')).toBe(true);
  });
});
