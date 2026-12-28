import { describe, expect, it } from 'vitest';
import {
  clampPlaybackRate,
  clampReverbMix,
  computeListeningStats,
  getSpeedPresetFx,
} from '../src/shared/stats';
import type { ListenEventRecord } from '../src/shared/types';

describe('listening stats & speed/pitch FX helpers', () => {
  it('clamps playbackRate to [0.8, 1.25] and reverbMix to [0, 0.6]', () => {
    expect(clampPlaybackRate(0.5)).toBe(0.8);
    expect(clampPlaybackRate(1.8)).toBe(1.25);
    expect(clampPlaybackRate(0.92)).toBe(0.92);
    expect(clampReverbMix(-1)).toBe(0);
    expect(clampReverbMix(2)).toBe(0.6);

    expect(getSpeedPresetFx('slowed-reverb')).toMatchObject({
      playbackRate: 0.84,
      preservesPitch: false,
    });
    expect(getSpeedPresetFx('nightcore')).toMatchObject({
      playbackRate: 1.22,
      preservesPitch: false,
    });
    expect(getSpeedPresetFx('normal')).toMatchObject({
      playbackRate: 1.0,
      preservesPitch: true,
      reverbMix: 0,
    });
  });

  it('aggregates weekly and monthly listening stats with favorite hour and top genres/artists', () => {
    const now = Date.UTC(2026, 11, 28, 15, 0, 0);
    const day = 24 * 60 * 60 * 1000;
    const events: ListenEventRecord[] = [
      { ts: now - 1 * day, hour: 22, seconds: 180, artist: 'Sqwore', genre: 'Hip-hop & Rap', source: 'wave' },
      { ts: now - 2 * day, hour: 22, seconds: 240, artist: 'madk1d', genre: 'Hip-hop & Rap', source: 'native' },
      { ts: now - 15 * day, hour: 14, seconds: 300, artist: 'ArtistOld', genre: 'Electronic', source: 'wave' },
      { ts: now - 40 * day, hour: 10, seconds: 500, artist: 'TooOld', genre: 'Rock', source: 'native' },
    ];

    const summary = computeListeningStats(events, now);
    expect(summary.week.totalSeconds).toBe(420);
    expect(summary.week.trackCount).toBe(2);
    expect(summary.week.favoriteHour).toBe(22);
    expect(summary.week.topGenres[0]).toEqual({ label: 'Hip-hop & Rap', seconds: 420 });
    expect(summary.week.topArtists[0]).toEqual({ label: 'madk1d', seconds: 240 });

    expect(summary.month.totalSeconds).toBe(720);
    expect(summary.month.trackCount).toBe(3);
  });
});
