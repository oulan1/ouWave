import { getSmartMix, loadScoringState, saveSmartMix, SMART_MIX_TTL_MS } from './db';
import { passesHardFilters } from './filters';
import { isDisplayableGenre } from './genres';
import { buildWaveQueue } from './recommender';
import { fetchCharts, fetchRelatedTracks, fetchUserTasteTracks } from './sc-api';
import {
  DEFAULT_WAVE_FILTERS,
  type ScScoringState,
  type ScTrack,
  type SessionInfo,
  type SmartMixId,
  type SmartMixRecord,
} from './types';

export const SMART_MIX_META: Record<SmartMixId, { title: string; subtitle: string }> = {
  daily: {
    title: 'Микс дня',
    subtitle: 'Персональная подборка на основе лайков, репостов, плейлистов и истории ouWave',
  },
  forgotten: {
    title: 'Забытые лайки',
    subtitle: 'Любимые треки, которые ты давно не включал в «Моей волне»',
  },
  discovery: {
    title: 'Открытия',
    subtitle: 'Новые артисты и треки вне твоей медиатеки в твоих любимых жанрах',
  },
};

function pickSample<T>(items: T[], count: number): T[] {
  if (items.length <= count) return [...items];
  const pool = [...items];
  const out: T[] = [];
  while (out.length < count && pool.length > 0) {
    const idx = Math.floor(Math.random() * pool.length);
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

/** Pure selector for «Забытые лайки» (exported for unit tests). */
export function selectForgottenLikes(
  tasteTracks: ScTrack[],
  state: ScScoringState,
  currentUserId: number | null,
  limit = 25,
): ScTrack[] {
  const unique = new Map<number, ScTrack>();
  const ctx = {
    currentUserId,
    filters: DEFAULT_WAVE_FILTERS,
    state,
    now: Date.now(),
  };
  for (const t of tasteTracks) {
    if (!t?.id || unique.has(t.id)) continue;
    if (!passesHardFilters(t, { ...ctx, state: { ...state, trackHistory: new Map() } })) continue;
    if (state.bannedTrackIds.has(t.id) || state.mutedArtistIds.has(t.user_id)) continue;
    if (state.sessionHistoryTrackIds.has(t.id)) continue;
    unique.set(t.id, t);
  }

  return [...unique.values()]
    .sort((a, b) => {
      const pa = state.trackHistory.get(a.id)?.playedAt ?? 0;
      const pb = state.trackHistory.get(b.id)?.playedAt ?? 0;
      if (pa !== pb) return pa - pb; // oldest played (or never played in wave) first
      return (b.likes_count ?? 0) - (a.likes_count ?? 0);
    })
    .slice(0, limit);
}

/** Pure selector for «Открытия» (exported for unit tests). */
export function selectDiscoveryTracks(
  candidates: ScTrack[],
  state: ScScoringState,
  currentUserId: number | null,
  limit = 20,
): ScTrack[] {
  return buildWaveQueue({
    candidates,
    currentUserId,
    filters: { ...DEFAULT_WAVE_FILTERS, mood: 'unfamiliar' },
    state,
    queueSize: limit,
    noveltyRatio: 0.45,
  });
}

/**
 * Loads a smart mix from IndexedDB if fresh (<24h), otherwise builds and caches it.
 */
export async function loadOrBuildSmartMix(
  id: SmartMixId,
  session: SessionInfo,
  forceRefresh = false,
): Promise<SmartMixRecord> {
  if (!forceRefresh) {
    const cached = await getSmartMix(id);
    if (cached && cached.tracks.length > 0 && Date.now() - cached.updatedAt < SMART_MIX_TTL_MS) {
      return cached;
    }
  }

  const meta = SMART_MIX_META[id];
  const state = await loadScoringState();
  const userId = session.currentUser?.id ?? null;

  if (!session.clientId) {
    const empty: SmartMixRecord = {
      id,
      title: meta.title,
      subtitle: meta.subtitle,
      tracks: [],
      updatedAt: 0,
    };
    return empty;
  }

  const taste = session.oauthToken
    ? await fetchUserTasteTracks(session)
    : {
        likedTracks: [],
        playlistTracks: [],
        repostedTracks: [],
        allTracks: [],
        likedTrackIds: [],
        seedTrackIds: [],
      };

  let tracks: ScTrack[] = [];

  if (id === 'forgotten') {
    tracks = selectForgottenLikes(taste.allTracks, state, userId, 25);
  } else {
    const seedIds = pickSample(taste.seedTrackIds, 5);
    const topGenres = [...state.genreWeights.entries()]
      .filter(([g, w]) => w > 0 && isDisplayableGenre(g))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([g]) => g);

    const tasks: Promise<ScTrack[]>[] = seedIds.map((sid) =>
      fetchRelatedTracks(sid, session, 25),
    );
    for (const g of topGenres) {
      tasks.push(fetchCharts(session, g, 'trending', 20));
    }
    if (tasks.length === 0) {
      tasks.push(fetchCharts(session, undefined, 'top', 40));
    }
    const groups = await Promise.all(tasks);
    const pool: ScTrack[] = [];
    for (const list of groups) pool.push(...list);

    if (id === 'discovery') {
      tracks = selectDiscoveryTracks(pool, state, userId, 20);
    } else {
      tracks = buildWaveQueue({
        candidates: [...pool, ...taste.likedTracks.slice(0, 20)],
        currentUserId: userId,
        filters: DEFAULT_WAVE_FILTERS,
        state,
        queueSize: 20,
      });
    }
  }

  const record: SmartMixRecord = {
    id,
    title: meta.title,
    subtitle: meta.subtitle,
    tracks,
    updatedAt: Date.now(),
  };
  if (tracks.length > 0) {
    await saveSmartMix(record).catch(() => {});
  }
  return record;
}
