import { normalizeGenre } from './genres';
import type { LanguageFilter, ScScoringState, ScTrack, WaveFilters } from './types';

export const MIN_DURATION_MS = 35_000;
export const MAX_DURATION_MS = 600_000;
export const NICHE_MIN_PLAYS = 1_000;
export const NICHE_MAX_PLAYS = 50_000;
export const NICHE_MIN_LIKE_RATIO = 0.03;

const CYRILLIC_RE = /[\u0400-\u04FF]/;
const INSTRUMENTAL_GENRES = new Set(['Ambient', 'Classical', 'Piano', 'Soundtrack']);
const INSTRUMENTAL_KEYWORDS_RE =
  /\b(instrumental|инструментал|без\s+слов|type\s+beat|karaoke|караоке|minus|минус|no\s+vocals|orchestral|beat\s+tape|ost)\b/i;
const VOCAL_KEYWORDS_RE = /\b(feat\.?|ft\.?|vocal|вокал|cover|кавер|lyrics|текст|song|песня)\b/i;

export function parseTrackTags(tagList?: string): string[] {
  if (!tagList) return [];
  const tags: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(tagList)) !== null) {
    const raw = (match[1] ?? match[2] ?? '').trim().toLowerCase();
    if (raw && raw.length <= 32) tags.push(raw);
  }
  return tags;
}

export function classifyTrackLanguage(track: ScTrack): Exclude<LanguageFilter, 'any'> {
  const title = track.title ?? '';
  const artist = track.user?.username ?? '';
  const tags = track.tag_list ?? '';
  const genre = normalizeGenre(track.genre, track.tag_list);
  const combinedMeta = `${title} ${tags}`;

  if (
    INSTRUMENTAL_KEYWORDS_RE.test(combinedMeta) ||
    (INSTRUMENTAL_GENRES.has(genre) && !VOCAL_KEYWORDS_RE.test(title))
  ) {
    return 'instrumental';
  }

  if (CYRILLIC_RE.test(title) || CYRILLIC_RE.test(artist) || CYRILLIC_RE.test(tags)) {
    return 'ru';
  }

  return 'foreign';
}

export function hasPlayableFullTranscoding(track: ScTrack): boolean {
  const policy = track.policy?.toUpperCase();
  if (policy === 'SNIP' || policy === 'BLOCK') return false;
  const transcodings = track.media?.transcodings;
  if (!transcodings || transcodings.length === 0) return false;
  return transcodings.some(
    (t) => !t.snipped && (t.format?.protocol === 'hls' || t.format?.protocol === 'progressive'),
  );
}

export function isNicheTrack(track: ScTrack): boolean {
  const plays = track.playback_count ?? 0;
  const likes = track.likes_count ?? 0;
  if (plays < NICHE_MIN_PLAYS || plays > NICHE_MAX_PLAYS) return false;
  return likes / plays >= NICHE_MIN_LIKE_RATIO;
}

export interface FilterContext {
  currentUserId: number | null;
  filters: WaveFilters;
  state: ScScoringState;
  now?: number;
  /** Used as a last-resort fallback if strict discovery leaves the pool nearly empty. */
  allowSeenFallback?: boolean;
}

export function passesHardFilters(track: ScTrack, ctx: FilterContext): boolean {
  const now = ctx.now ?? Date.now();

  // 1. Never include user's own tracks
  if (ctx.currentUserId != null && track.user_id === ctx.currentUserId) return false;

  // 2. Reject 30s Go+ snips / non-streamable tracks
  if (!hasPlayableFullTranscoding(track)) return false;

  // 3. Reject short clips (<35s) and long mixes/podcasts (>10m)
  if (!Number.isFinite(track.duration) || track.duration < MIN_DURATION_MS || track.duration > MAX_DURATION_MS) {
    return false;
  }

  // 4. Reject banned tracks, muted artists, and tracks on cooldown (outside 'favorite' mode)
  if (ctx.state.bannedTrackIds.has(track.id)) return false;
  if (ctx.state.mutedArtistIds.has(track.user_id)) return false;

  if (ctx.filters.mood !== 'favorite') {
    const hist = ctx.state.trackHistory.get(track.id);
    if (hist && hist.cooldownUntil > now) return false;
  }

  return true;
}

export function passesUserFilters(track: ScTrack, ctx: FilterContext): boolean {
  const { filters, state } = ctx;

  // Genre multi-select filter
  if (filters.genres.length > 0) {
    const genre = normalizeGenre(track.genre, track.tag_list);
    if (!genre) return false;
    const allowed = new Set(filters.genres.map((g) => g.toLowerCase()));
    if (!allowed.has(genre.toLowerCase())) return false;
  }

  // Language filter
  if (filters.language !== 'any') {
    if (classifyTrackLanguage(track) !== filters.language) return false;
  }

  // Mood mode strict constraints
  if (filters.mood === 'unfamiliar') {
    if (state.likedTrackIds.has(track.id)) return false;
    if (state.sessionHistoryTrackIds.has(track.id)) return false;
    if (state.trackHistory.has(track.id)) return false;
  } else if (filters.mood === 'default') {
    // «Моя волна» by default is for discovering fresh music: avoid already-liked & recently heard tracks
    if (state.likedTrackIds.has(track.id)) return false;
    if (!ctx.allowSeenFallback && state.sessionHistoryTrackIds.has(track.id)) return false;
  } else if (filters.mood === 'niche') {
    if (!isNicheTrack(track)) return false;
  } else if (filters.mood === 'popular') {
    if ((track.playback_count ?? 0) < 50_000) return false;
  }

  return true;
}

export function filterCandidates(tracks: ScTrack[], ctx: FilterContext): ScTrack[] {
  const seen = new Set<number>();
  const out: ScTrack[] = [];
  for (const track of tracks) {
    if (!track || seen.has(track.id)) continue;
    seen.add(track.id);
    if (!passesHardFilters(track, ctx)) continue;
    if (!passesUserFilters(track, ctx)) continue;
    out.push(track);
  }
  return out;
}
