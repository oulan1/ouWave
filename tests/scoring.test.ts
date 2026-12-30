import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach } from 'vitest';
import {
  addWeight,
  applyTasteBaseline,
  getTasteBaseline,
  getWaveDashboardData,
  loadScoringState,
  recordArtistDislike,
  resetAllWaveData,
  resetDbConnectionForTests,
} from '../src/shared/db';
import {
  COOLDOWN_ENGAGED_MS,
  COOLDOWN_FINISHED_MS,
  COOLDOWN_SKIP_MS,
  scoreAddToPlaylist,
  scoreColdStart,
  scoreDislike,
  scoreLike,
  scorePlaybackEnd,
  scoreReplay,
  scoreSeekBack,
  shouldMuteArtist,
} from '../src/shared/scoring';

describe('scoring engine', () => {
  beforeEach(async () => {
    resetDbConnectionForTests();
    await resetAllWaveData();
  });

  it('uses balanced cold-start weights (gentler than active likes +5/+3, strong enough to avoid noise)', () => {
    const cs = scoreColdStart();
    expect(cs.artistDelta).toBeCloseTo(0.7, 2);
    expect(cs.genreTagDelta).toBeCloseTo(0.55, 2);
    expect(cs.artistDelta).toBeLessThan(scoreLike().artistDelta);
  });

  it('gives strictly 0/0 on seek back of 10s and 29s, and +3/+2 on >=30s once per play', () => {
    expect(scoreSeekBack(10, false)).toMatchObject({ artistDelta: 0, genreTagDelta: 0 });
    expect(scoreSeekBack(29, false)).toMatchObject({ artistDelta: 0, genreTagDelta: 0 });
    expect(scoreSeekBack(29.9, false)).toMatchObject({ artistDelta: 0, genreTagDelta: 0 });

    const first = scoreSeekBack(30, false);
    expect(first.artistDelta).toBe(3);
    expect(first.genreTagDelta).toBe(2);

    // Must not stack twice during the same playback
    expect(scoreSeekBack(45, true)).toMatchObject({ artistDelta: 0, genreTagDelta: 0 });
    expect(scoreReplay(true)).toMatchObject({ artistDelta: 0, genreTagDelta: 0 });
    expect(scoreReplay(false)).toMatchObject({ artistDelta: 3, genreTagDelta: 2 });
  });

  it('scores playback endings with Yandex-style Listen+ (>=50%) and full listen (>=80%) without penalizing short skips', () => {
    expect(scorePlaybackEnd(180, 200)).toMatchObject({
      artistDelta: 2.5,
      genreTagDelta: 1.5,
      cooldownMs: COOLDOWN_FINISHED_MS,
      outcome: 'finished',
    });
    expect(scorePlaybackEnd(120, 200)).toMatchObject({
      artistDelta: 0.75,
      genreTagDelta: 0.5,
      cooldownMs: COOLDOWN_ENGAGED_MS,
      outcome: 'engaged',
    });
    expect(scorePlaybackEnd(40, 200)).toMatchObject({
      artistDelta: 0,
      genreTagDelta: 0,
      cooldownMs: COOLDOWN_SKIP_MS,
      outcome: 'skip_mid',
    });
    expect(scorePlaybackEnd(10, 200)).toMatchObject({
      artistDelta: 0,
      genreTagDelta: 0,
      cooldownMs: COOLDOWN_SKIP_MS,
      outcome: 'skip_early',
    });
    expect(scoreAddToPlaylist()).toMatchObject({
      artistDelta: 4,
      genreTagDelta: 2.5,
      outcome: 'like',
    });
  });

  it('scores like and dislike correctly and auto-mutes artist on 3rd dislike', async () => {
    expect(scoreLike()).toMatchObject({ artistDelta: 5, genreTagDelta: 3 });
    expect(scoreDislike()).toMatchObject({
      artistDelta: -4,
      genreTagDelta: -1.5,
      banTrack: true,
      incrementDislike: true,
    });
    expect(shouldMuteArtist(2)).toBe(false);
    expect(shouldMuteArtist(3)).toBe(true);

    const d1 = await recordArtistDislike(777, 'Test Artist', 3);
    expect(d1.dislikes).toBe(1);
    expect(d1.muted).toBe(false);

    const d2 = await recordArtistDislike(777, 'Test Artist', 3);
    expect(d2.dislikes).toBe(2);
    expect(d2.muted).toBe(false);

    const d3 = await recordArtistDislike(777, 'Test Artist', 3);
    expect(d3.dislikes).toBe(3);
    expect(d3.muted).toBe(true);
  });

  it('deduplicates artists sharing the same nickname and returns tags leaderboard in dashboard data', async () => {
    await addWeight('weights_artists', '101', '2kizz', 4.5);
    await addWeight('weights_artists', '202', '2Kizz', 1.2);
    await addWeight('weights_tags', 'phonk', 'phonk', 3.2);
    const dash = await getWaveDashboardData();
    const matches = dash.artistsTop.filter((a) => a.label.toLowerCase() === '2kizz');
    expect(matches).toHaveLength(1);
    expect(matches[0].weight).toBe(4.5);
    expect(dash.tagsTop.some((t) => t.key === 'phonk' && t.weight === 3.2)).toBe(true);
  });

  it('preserves baseline tastes (likes & playlists) when resetting the wave', async () => {
    await applyTasteBaseline(
      {
        updatedAt: Date.now(),
        likedTrackIds: [111, 222],
        seedTrackIds: [111, 222, 333],
        artists: [{ key: '10', label: 'BaseArtist', weight: 2.1 }],
        genres: [{ key: 'Hip-hop & Rap', label: 'Hip-hop & Rap', weight: 1.65 }],
        tags: [{ key: 'trap', label: 'trap', weight: 1.1 }],
      },
      true,
    );
    await addWeight('weights_artists', '99', 'TempNoiseArtist', 8.0);
    await recordArtistDislike(88, 'MutedGuy', 3);

    await resetAllWaveData({ preserveBaseline: true });

    const state = await loadScoringState();
    expect(state.artistWeights.get(10)).toBe(2.1);
    expect(state.artistWeights.has(99)).toBe(false);
    expect(state.genreWeights.get('Hip-hop & Rap')).toBe(1.65);
    expect(state.mutedArtistIds.size).toBe(0);
    expect(state.likedTrackIds.has(111)).toBe(true);
    expect(state.likedTrackIds.has(222)).toBe(true);

    const saved = await getTasteBaseline();
    expect(saved?.seedTrackIds).toEqual([111, 222, 333]);
  });
});
