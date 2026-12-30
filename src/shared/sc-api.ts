import { GENRE_SLUGS, SC_GENRES, type ScGenre } from './genres';
import type { ResolvedTrackStream, ScTrack, ScTranscoding, ScUser, SessionInfo } from './types';

const API_BASE = 'https://api-v2.soundcloud.com';

export function upgradeArtworkUrl(url?: string | null, size = 't300x300'): string {
  if (!url) return '';
  // Use only official SoundCloud sizes (t500x500 / t300x300 / large) — t200x200 / t120x120 404 on older uploads!
  const safeSize = size === 't200x200' || size === 't120x120' ? 't300x300' : size;
  if (url.includes('default_avatar')) return url;
  return url.replace('-large.', `-${safeSize}.`).replace('-t50x50.', `-${safeSize}.`);
}

function buildHeaders(session: SessionInfo): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (session.oauthToken) {
    headers.Authorization = session.oauthToken.startsWith('OAuth ')
      ? session.oauthToken
      : `OAuth ${session.oauthToken}`;
  }
  return headers;
}

function appendClientId(url: string, clientId: string | null): string {
  if (!clientId) return url;
  const parsed = new URL(url);
  if (!parsed.searchParams.has('client_id')) {
    parsed.searchParams.set('client_id', clientId);
  }
  return parsed.toString();
}

export function selectBestTranscoding(track: ScTrack): ScTranscoding | null {
  if (track.policy && track.policy.toUpperCase() === 'SNIP') return null;
  const list = (track.media?.transcodings ?? []).filter((t) => !t.snipped);
  if (list.length === 0) return null;

  // Prefer high quality HLS AAC (modern SC default), then HLS MP3/Opus, then progressive MP3
  const priority = [
    (t: ScTranscoding) => t.format?.protocol === 'hls' && /aac_160|aac/.test(t.preset ?? ''),
    (t: ScTranscoding) => t.format?.protocol === 'hls' && /mp3/.test(t.preset ?? t.format.mime_type),
    (t: ScTranscoding) => t.format?.protocol === 'hls' && /opus/.test(t.preset ?? t.format.mime_type),
    (t: ScTranscoding) => t.format?.protocol === 'hls',
    (t: ScTranscoding) => t.format?.protocol === 'progressive' && /mp3|mpeg/.test(t.format.mime_type),
    (t: ScTranscoding) => t.format?.protocol === 'progressive',
  ];

  for (const matcher of priority) {
    const found = list.find(matcher);
    if (found) return found;
  }
  return null;
}

async function fetchJson<T>(
  url: string,
  session: SessionInfo,
  signal?: AbortSignal,
): Promise<T | null> {
  if (!session.clientId && !session.oauthToken) return null;
  const finalUrl = appendClientId(url, session.clientId);
  try {
    const res = await fetch(finalUrl, {
      headers: buildHeaders(session),
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchMe(session: SessionInfo, signal?: AbortSignal): Promise<ScUser | null> {
  if (!session.oauthToken) return null;
  return fetchJson<ScUser>(`${API_BASE}/me`, session, signal);
}

interface ScPlaylistLike {
  id?: number;
  title?: string;
  tracks?: (ScTrack | { id?: number })[];
}

export interface UserTasteTracks {
  likedTracks: ScTrack[];
  playlistTracks: ScTrack[];
  repostedTracks: ScTrack[];
  allTracks: ScTrack[];
  likedTrackIds: number[];
  seedTrackIds: number[];
}

export async function fetchTracksByIds(
  ids: number[],
  session: SessionInfo,
  signal?: AbortSignal,
): Promise<ScTrack[]> {
  const unique = [...new Set(ids.filter((id) => Number.isFinite(id) && id > 0))].slice(0, 100);
  if (unique.length === 0) return [];
  const out: ScTrack[] = [];
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const data = await fetchJson<ScTrack[]>(
      `${API_BASE}/tracks?ids=${chunk.join(',')}`,
      session,
      signal,
    );
    if (Array.isArray(data)) {
      for (const t of data) {
        if (t && t.id) out.push(t);
      }
    }
  }
  return out;
}

export async function fetchUserLikes(
  session: SessionInfo,
  limit = 150,
  signal?: AbortSignal,
): Promise<ScTrack[]> {
  const userId = session.currentUser?.id;
  if (!userId || !session.oauthToken) return [];
  const data = await fetchJson<{ collection?: { track?: ScTrack }[] }>(
    `${API_BASE}/users/${userId}/likes?limit=${Math.min(limit, 200)}`,
    session,
    signal,
  );
  return (data?.collection ?? [])
    .map((item) => item.track)
    .filter((t): t is ScTrack => Boolean(t && t.id));
}

export async function fetchOwnedPlaylists(
  session: SessionInfo,
): Promise<{ id: number; title: string; trackCount: number }[]> {
  const userId = session.currentUser?.id;
  if (!userId || !session.oauthToken || !session.clientId) return [];
  const data = await fetchJson<{
    collection?: { id?: number; title?: string; user_id?: number; track_count?: number; tracks?: { id?: number }[] }[];
  }>(`${API_BASE}/users/${userId}/playlists?limit=50`, session);
  const out: { id: number; title: string; trackCount: number }[] = [];
  for (const p of data?.collection ?? []) {
    if (!p?.id || !p.title) continue;
    if (p.user_id && p.user_id !== userId) continue;
    out.push({
      id: p.id,
      title: p.title,
      trackCount: typeof p.track_count === 'number' ? p.track_count : (p.tracks?.length ?? 0),
    });
  }
  return out;
}

export async function addTrackToPlaylistRemote(
  playlistId: number,
  trackId: number,
  session: SessionInfo,
): Promise<{ ok: boolean; alreadyExists?: boolean; needsAuth?: boolean }> {
  if (!session.oauthToken || !session.clientId) {
    return { ok: false, needsAuth: true };
  }
  try {
    const existing = await fetchJson<{ tracks?: { id?: number }[] }>(
      `${API_BASE}/playlists/${playlistId}`,
      session,
    );
    const ids = (existing?.tracks ?? [])
      .map((t) => t?.id)
      .filter((id): id is number => typeof id === 'number' && id > 0);
    if (ids.includes(trackId)) {
      return { ok: true, alreadyExists: true };
    }
    const url = appendClientId(`${API_BASE}/playlists/${playlistId}`, session.clientId);
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        ...buildHeaders(session),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ playlist: { tracks: [...ids, trackId] } }),
    });
    return { ok: res.ok, alreadyExists: false };
  } catch {
    return { ok: false };
  }
}

export async function fetchUserPlaylists(
  session: SessionInfo,
  limit = 25,
  signal?: AbortSignal,
): Promise<ScPlaylistLike[]> {
  const userId = session.currentUser?.id;
  if (!userId || !session.oauthToken) return [];
  const primary = await fetchJson<{
    collection?: ({ playlist?: ScPlaylistLike } & ScPlaylistLike)[];
  }>(
    `${API_BASE}/users/${userId}/playlists?limit=${Math.min(limit, 50)}`,
    session,
    signal,
  );
  const rows = primary?.collection ?? [];
  return rows
    .map((row) => (row.playlist ? row.playlist : row))
    .filter((p): p is ScPlaylistLike => Boolean(p && Array.isArray(p.tracks)));
}

export async function fetchUserReposts(
  session: SessionInfo,
  limit = 100,
  signal?: AbortSignal,
): Promise<{ tracks: ScTrack[]; playlists: ScPlaylistLike[] }> {
  const userId = session.currentUser?.id;
  if (!userId || !session.clientId) return { tracks: [], playlists: [] };
  const data = await fetchJson<{ collection?: { track?: ScTrack; playlist?: ScPlaylistLike }[] }>(
    `${API_BASE}/stream/users/${userId}/reposts?limit=${Math.min(limit, 200)}`,
    session,
    signal,
  );
  const tracks: ScTrack[] = [];
  const playlists: ScPlaylistLike[] = [];
  for (const item of data?.collection ?? []) {
    if (item.track && item.track.id) {
      tracks.push(item.track);
    } else if (item.playlist && Array.isArray(item.playlist.tracks)) {
      playlists.push(item.playlist);
    }
  }
  return { tracks, playlists };
}

export async function fetchUserTasteTracks(
  session: SessionInfo,
  signal?: AbortSignal,
): Promise<UserTasteTracks> {
  const userId = session.currentUser?.id;
  if (!userId || !session.oauthToken) {
    return {
      likedTracks: [],
      playlistTracks: [],
      repostedTracks: [],
      allTracks: [],
      likedTrackIds: [],
      seedTrackIds: [],
    };
  }

  const [likesData, playlists, reposts] = await Promise.all([
    fetchJson<{ collection?: { track?: ScTrack; playlist?: ScPlaylistLike }[] }>(
      `${API_BASE}/users/${userId}/likes?limit=150`,
      session,
      signal,
    ),
    fetchUserPlaylists(session, 25, signal),
    fetchUserReposts(session, 100, signal),
  ]);

  const likedTracks: ScTrack[] = [];
  const likedTrackIds: number[] = [];
  const seenIds = new Set<number>();
  const likedPlaylists: ScPlaylistLike[] = [];

  for (const item of likesData?.collection ?? []) {
    if (item.track && item.track.id && !seenIds.has(item.track.id)) {
      seenIds.add(item.track.id);
      likedTracks.push(item.track);
      likedTrackIds.push(item.track.id);
    } else if (item.playlist && Array.isArray(item.playlist.tracks)) {
      likedPlaylists.push(item.playlist);
    }
  }

  const repostedTracks: ScTrack[] = [];
  for (const t of reposts.tracks) {
    if (!seenIds.has(t.id)) {
      seenIds.add(t.id);
      repostedTracks.push(t);
    }
  }

  const playlistTracks: ScTrack[] = [];
  const missingPlaylistIds: number[] = [];
  const playlistSeen = new Set<number>();

  for (const pl of [...playlists, ...likedPlaylists, ...reposts.playlists]) {
    for (const entry of pl.tracks ?? []) {
      const id = entry?.id;
      if (!id || seenIds.has(id) || playlistSeen.has(id)) continue;
      playlistSeen.add(id);
      const asTrack = entry as ScTrack;
      if (asTrack.title && asTrack.user_id && asTrack.media?.transcodings) {
        playlistTracks.push(asTrack);
      } else if (missingPlaylistIds.length < 80) {
        missingPlaylistIds.push(id);
      }
    }
  }

  if (missingPlaylistIds.length > 0) {
    const resolved = await fetchTracksByIds(missingPlaylistIds, session, signal);
    for (const t of resolved) {
      if (!seenIds.has(t.id) && !playlistTracks.some((p) => p.id === t.id)) {
        playlistTracks.push(t);
      }
    }
  }

  const allTracks = [...likedTracks, ...repostedTracks, ...playlistTracks];
  const seedTrackIds = [
    ...new Set([
      ...likedTrackIds,
      ...repostedTracks.map((t) => t.id),
      ...playlistTracks.map((t) => t.id),
      ...missingPlaylistIds,
    ]),
  ].slice(0, 300);

  return {
    likedTracks,
    playlistTracks,
    repostedTracks,
    allTracks,
    likedTrackIds: likedTrackIds.slice(0, 200),
    seedTrackIds,
  };
}

export async function fetchRelatedTracks(
  trackId: number,
  session: SessionInfo,
  limit = 30,
  signal?: AbortSignal,
): Promise<ScTrack[]> {
  const data = await fetchJson<{ collection?: ScTrack[] }>(
    `${API_BASE}/tracks/${trackId}/related?limit=${limit}`,
    session,
    signal,
  );
  return data?.collection ?? [];
}

export async function fetchCharts(
  session: SessionInfo,
  genre?: string,
  kind: 'top' | 'trending' = 'top',
  limit = 40,
  signal?: AbortSignal,
  offset = 0,
): Promise<ScTrack[]> {
  const slug =
    genre && SC_GENRES.includes(genre as ScGenre)
      ? `soundcloud:genres:${GENRE_SLUGS[genre as ScGenre]}`
      : 'soundcloud:genres:all-music';
  const offsetParam = offset > 0 ? `&offset=${Math.floor(offset)}` : '';
  const data = await fetchJson<{ collection?: { track?: ScTrack }[] }>(
    `${API_BASE}/charts?kind=${kind}&genre=${encodeURIComponent(slug)}&limit=${limit}${offsetParam}`,
    session,
    signal,
  );
  return (data?.collection ?? [])
    .map((item) => item.track)
    .filter((t): t is ScTrack => Boolean(t && t.id));
}

export async function searchTracks(
  query: string,
  session: SessionInfo,
  limit = 30,
  genre?: string,
  signal?: AbortSignal,
  offset = 0,
): Promise<ScTrack[]> {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
  });
  if (genre) params.set('filter.genre_or_tag', genre);
  if (offset > 0) params.set('offset', String(Math.floor(offset)));
  const data = await fetchJson<{ collection?: ScTrack[] }>(
    `${API_BASE}/search/tracks?${params.toString()}`,
    session,
    signal,
  );
  return data?.collection ?? [];
}

export async function fetchTrackById(
  trackId: number,
  session: SessionInfo,
  signal?: AbortSignal,
): Promise<ScTrack | null> {
  return fetchJson<ScTrack>(`${API_BASE}/tracks/${trackId}`, session, signal);
}

export async function resolveTrackStream(
  track: ScTrack,
  session: SessionInfo,
  signal?: AbortSignal,
): Promise<ResolvedTrackStream | null> {
  const transcoding = selectBestTranscoding(track);
  if (!transcoding) return null;

  const data = await fetchJson<{ url?: string }>(transcoding.url, session, signal);
  if (!data?.url) return null;

  return {
    track,
    streamUrl: data.url,
    protocol: transcoding.format.protocol === 'progressive' ? 'progressive' : 'hls',
    resolvedAt: Date.now(),
  };
}

export async function resolveTrackById(
  trackId: number,
  session: SessionInfo,
  signal?: AbortSignal,
): Promise<ResolvedTrackStream | null> {
  const track = await fetchTrackById(trackId, session, signal);
  if (!track) return null;
  return resolveTrackStream(track, session, signal);
}

export async function setTrackLikeRemote(
  trackId: number,
  liked: boolean,
  session: SessionInfo,
): Promise<{ ok: boolean; needsAuth?: boolean }> {
  const userId = session.currentUser?.id;
  if (!userId || !session.oauthToken || !session.clientId) {
    return { ok: false, needsAuth: true };
  }
  const url = appendClientId(
    `${API_BASE}/users/${userId}/track_likes/${trackId}`,
    session.clientId,
  );
  try {
    const res = await fetch(url, {
      method: liked ? 'PUT' : 'DELETE',
      headers: buildHeaders(session),
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

let playHistoryPostDisabled = false;

/**
 * Best-effort sync of a genuine My Wave listen (>= 8s played) to the user's personal
 * SoundCloud listening history. Stops automatically if SC rejects the endpoint so
 * DevTools is never spammed with errors; native SC history UI is also merged locally.
 */
export async function recordTrackPlayHistoryRemote(
  trackId: number,
  session: SessionInfo,
): Promise<boolean> {
  if (playHistoryPostDisabled || !session.oauthToken || !session.clientId) return false;
  const url = appendClientId(`${API_BASE}/me/play-history`, session.clientId);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        ...buildHeaders(session),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ track_urn: `soundcloud:tracks:${trackId}` }),
    });
    if ([400, 401, 403, 404, 405].includes(res.status)) {
      playHistoryPostDisabled = true;
      return false;
    }
    return res.ok;
  } catch {
    return false;
  }
}
