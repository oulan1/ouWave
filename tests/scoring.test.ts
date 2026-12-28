import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach } from 'vitest';
import {
  recordArtistDislike,
  resetAllWaveData,
  resetDbConnectionForTests,
} from '../src/shared/db';
import {
  COOLDOWN_EARLY_SKIP_MS,
  COOLDOWN_FINISHED_MS,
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

  it('scores playback endings and skip brackets accurately', () => {
    expect(scorePlaybackEnd(180, 200)).toMatchObject({
      artistDelta: 2,
      genreTagDelta: 1,
      cooldownMs: COOLDOWN_FINISHED_MS,
      outcome: 'finished',
    });
    expect(scorePlaybackEnd(120, 200)).toMatchObject({
      artistDelta: 0,
      genreTagDelta: 0,
      cooldownMs: 0,
      outcome: 'skip_late',
    });
    expect(scorePlaybackEnd(40, 200)).toMatchObject({
      artistDelta: -0.5,
      genreTagDelta: 0,
      cooldownMs: 0,
      outcome: 'skip_mid',
    });
    expect(scorePlaybackEnd(10, 200)).toMatchObject({
      artistDelta: -2,
      genreTagDelta: -1,
      cooldownMs: COOLDOWN_EARLY_SKIP_MS,
      outcome: 'skip_early',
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
});
