import { ACTIVITY_PROFILE, ADJACENT_GENRES, normalizeGenre } from './genres';
import { filterCandidates, parseTrackTags } from './filters';
import type { ScScoringState, ScTrack, WaveFilters } from './types';

export function compressWeight(w: number): number {
  return Math.sign(w) * Math.log1p(Math.abs(w));
}

export function scoreCandidateTrack(
  track: ScTrack,
  state: ScScoringState,
  filters: WaveFilters,
): number {
  const artistW = compressWeight(state.artistWeights.get(track.user_id) ?? 0);
  const genre = normalizeGenre(track.genre, track.tag_list);
  const genreW = genre ? compressWeight(state.genreWeights.get(genre) ?? 0) : 0;

  const tags = parseTrackTags(track.tag_list);
  let tagSum = 0;
  for (const tag of tags.slice(0, 6)) {
    tagSum += compressWeight(state.tagWeights.get(tag) ?? 0);
  }
  const tagW = tags.length > 0 ? tagSum / Math.min(tags.length, 6) : 0;

  let score = artistW * 1.35 + genreW * 1.0 + tagW * 0.65;

  // Mood bias
  const plays = track.playback_count ?? 0;
  const likes = track.likes_count ?? 0;
  const engagement = plays > 0 ? likes / plays : 0;

  if (filters.mood === 'favorite') {
    if (state.likedTrackIds.has(track.id)) score += 2.2;
    score += artistW * 0.8;
  } else if (filters.mood === 'popular') {
    score += Math.log10(Math.max(plays, 10)) * 0.6;
  } else if (filters.mood === 'niche') {
    score += engagement * 12;
  } else if (filters.mood === 'unfamiliar') {
    if (!state.artistWeights.has(track.user_id)) score += 1.0;
  }

  // Activity preset boost
  if (filters.activity !== 'none') {
    const profile = ACTIVITY_PROFILE[filters.activity];
    if (profile.genres.includes(genre)) score += 1.25;
    if (tags.some((t) => profile.tags.includes(t))) score += 0.9;
  }

  return score;
}

export function softmaxSample<T>(
  items: { item: T; score: number }[],
  temperature = 1.0,
  rng: () => number = Math.random,
): T | null {
  if (items.length === 0) return null;
  if (items.length === 1) return items[0].item;

  const safeTemp = Math.max(0.2, temperature);
  const maxScore = Math.max(...items.map((x) => x.score));
  const weights = items.map((x) => Math.exp((x.score - maxScore) / safeTemp));
  const total = weights.reduce((acc, w) => acc + w, 0);
  if (!Number.isFinite(total) || total <= 0) {
    return items[Math.floor(rng() * items.length)].item;
  }

  let threshold = rng() * total;
  for (let i = 0; i < items.length; i += 1) {
    threshold -= weights[i];
    if (threshold <= 0) return items[i].item;
  }
  return items[items.length - 1].item;
}

export interface QueueBuildOptions {
  candidates: ScTrack[];
  currentUserId: number | null;
  filters: WaveFilters;
  state: ScScoringState;
  recentTracks?: { artistId: number; genre: string; trackId: number }[];
  queueSize?: number;
  noveltyRatio?: number;
  rng?: () => number;
  now?: number;
}

/**
 * Checks strict anti-looping constraints:
 * 1. Artist repeat window: never back-to-back, min 7 tracks apart (4 in 'favorite' mode).
 * 2. Genre streak cap: unless locked to exactly 1 genre, max 2 consecutive of the same genre
 *    and max 40% (4 of 10) in a rolling 10-track window.
 */
export function respectsAntiLooping(
  candidate: ScTrack,
  history: { artistId: number; genre: string }[],
  filters: WaveFilters,
): boolean {
  const artistWindow = filters.mood === 'favorite' ? 3 : 6; // 6 preceding => gap >= 7
  const recentArtists = history.slice(-artistWindow);
  if (recentArtists.some((h) => h.artistId === candidate.user_id)) {
    return false;
  }

  const lockedSingleGenre = filters.genres.length === 1;
  if (!lockedSingleGenre) {
    const genre = normalizeGenre(candidate.genre, candidate.tag_list);
    if (genre) {
      // Max 2 in a row
      if (
        history.length >= 2 &&
        history[history.length - 1].genre === genre &&
        history[history.length - 2].genre === genre
      ) {
        return false;
      }
      // Max 40% (4 tracks) in rolling window of 10 (9 preceding + candidate <= 4)
      const recent10 = history.slice(-9);
      const sameGenreCount = recent10.filter((h) => h.genre === genre).length;
      if (sameGenreCount >= 4) {
        return false;
      }
    }
  }

  return true;
}

function getAdjacentGenreSet(state: ScScoringState, filters: WaveFilters): Set<string> {
  const seedGenres = new Set<string>();
  if (filters.genres.length > 0) {
    for (const g of filters.genres) seedGenres.add(g);
  } else {
    const top = [...state.genreWeights.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    for (const [g] of top) seedGenres.add(g);
  }

  const adjacent = new Set<string>();
  for (const g of seedGenres) {
    for (const adj of ADJACENT_GENRES[g] ?? []) {
      if (!seedGenres.has(adj)) adjacent.add(adj);
    }
  }
  return adjacent;
}

export function buildWaveQueue(opts: QueueBuildOptions): ScTrack[] {
  const rng = opts.rng ?? Math.random;
  const targetSize = opts.queueSize ?? 25;
  const noveltyRatio = opts.noveltyRatio ?? 0.22; // 20–25% novelty slots

  const filtered = filterCandidates(opts.candidates, {
    currentUserId: opts.currentUserId,
    filters: opts.filters,
    state: opts.state,
    now: opts.now,
  });

  const alreadyQueued = new Set<number>((opts.recentTracks ?? []).map((r) => r.trackId));
  const pool = filtered
    .filter((t) => !alreadyQueued.has(t.id))
    .map((track) => ({
      item: track,
      score: scoreCandidateTrack(track, opts.state, opts.filters),
      genre: normalizeGenre(track.genre, track.tag_list),
    }))
    .sort((a, b) => b.score - a.score);

  const adjacentGenres = getAdjacentGenreSet(opts.state, opts.filters);
  const rollingHistory: { artistId: number; genre: string }[] = (opts.recentTracks ?? []).map(
    (r) => ({ artistId: r.artistId, genre: r.genre }),
  );
  const result: ScTrack[] = [];

  while (result.length < targetSize && pool.length > 0) {
    const eligible = pool.filter((entry) =>
      respectsAntiLooping(entry.item, rollingHistory, opts.filters),
    );

    if (eligible.length === 0) {
      // Do NOT break anti-looping constraints if pool is exhausted of distinct artists/genres
      break;
    }

    const useNovelty = rng() < noveltyRatio;
    let picked: ScTrack | null = null;

    if (useNovelty) {
      const noveltyCandidates = eligible.filter(
        (entry) =>
          !opts.state.artistWeights.has(entry.item.user_id) ||
          adjacentGenres.has(entry.genre),
      );
      if (noveltyCandidates.length > 0) {
        picked = softmaxSample(noveltyCandidates.slice(0, 12), 1.35, rng);
      }
    }

    if (!picked) {
      picked = softmaxSample(eligible.slice(0, 14), 1.0, rng);
    }

    if (!picked) break;

    const idx = pool.findIndex((p) => p.item.id === picked!.id);
    if (idx !== -1) pool.splice(idx, 1);

    result.push(picked);
    rollingHistory.push({
      artistId: picked.user_id,
      genre: normalizeGenre(picked.genre, picked.tag_list),
    });
  }

  return result;
}
