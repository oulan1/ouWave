import { isDisplayableGenre } from './genres';
import type {
  ListenEventRecord,
  ListeningStatsPeriod,
  ListeningStatsSummary,
  SpeedPresetId,
  WaveAudioFx,
} from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

export function clampPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1.0;
  return Math.max(0.8, Math.min(1.25, Math.round(rate * 100) / 100));
}

export function clampReverbMix(mix: number): number {
  if (!Number.isFinite(mix)) return 0;
  return Math.max(0, Math.min(0.6, Math.round(mix * 100) / 100));
}

export function getSpeedPresetFx(preset: Exclude<SpeedPresetId, 'custom'>): WaveAudioFx {
  switch (preset) {
    case 'slowed-reverb':
      return { preset, playbackRate: 0.84, preservesPitch: false, reverbMix: 0.34 };
    case 'nightcore':
      return { preset, playbackRate: 1.22, preservesPitch: false, reverbMix: 0 };
    case 'normal':
    default:
      return { preset: 'normal', playbackRate: 1.0, preservesPitch: true, reverbMix: 0 };
  }
}

export function computePeriodStats(
  events: ListenEventRecord[],
  days: number,
  now = Date.now(),
): ListeningStatsPeriod {
  const cutoff = now - days * DAY_MS;
  const hourlySeconds = new Array<number>(24).fill(0);
  const genreTotals = new Map<string, number>();
  const artistTotals = new Map<string, { label: string; seconds: number }>();

  let totalSeconds = 0;
  let trackCount = 0;
  let waveCount = 0;
  let nativeCount = 0;

  for (const ev of events) {
    if (ev.ts < cutoff || ev.seconds <= 0) continue;
    totalSeconds += ev.seconds;
    trackCount += 1;
    if (ev.source === 'wave') waveCount += 1;
    else nativeCount += 1;

    const h = ev.hour >= 0 && ev.hour <= 23 ? ev.hour : new Date(ev.ts).getHours();
    hourlySeconds[h] += ev.seconds;

    if (ev.genre && isDisplayableGenre(ev.genre)) {
      genreTotals.set(ev.genre, (genreTotals.get(ev.genre) ?? 0) + ev.seconds);
    }

    const artistLabel = ev.artist?.trim();
    if (artistLabel) {
      const norm = artistLabel.toLowerCase();
      const prev = artistTotals.get(norm);
      artistTotals.set(norm, {
        label: prev?.label ?? artistLabel,
        seconds: (prev?.seconds ?? 0) + ev.seconds,
      });
    }
  }

  let favoriteHour: number | null = null;
  let maxHourSec = 0;
  for (let h = 0; h < 24; h += 1) {
    if (hourlySeconds[h] > maxHourSec) {
      maxHourSec = hourlySeconds[h];
      favoriteHour = h;
    }
  }

  const topGenres = [...genreTotals.entries()]
    .map(([label, seconds]) => ({ label, seconds }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 5);

  const topArtists = [...artistTotals.values()]
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 5);

  return {
    totalSeconds: Math.round(totalSeconds),
    trackCount,
    waveCount,
    nativeCount,
    favoriteHour,
    hourlySeconds: hourlySeconds.map((s) => Math.round(s)),
    topGenres,
    topArtists,
  };
}

export function computeListeningStats(
  events: ListenEventRecord[],
  now = Date.now(),
): ListeningStatsSummary {
  return {
    week: computePeriodStats(events, 7, now),
    month: computePeriodStats(events, 30, now),
  };
}
