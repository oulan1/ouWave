import { GENRE_SLUGS, SC_GENRES, type ScGenre } from './genres';
import type { ResolvedTrackStream, ScTrack, ScTranscoding, ScUser, SessionInfo } from './types';

const API_BASE = 'https://api-v2.soundcloud.com';

export function upgradeArtworkUrl(url?: string | null, size = 't500x500'): string {
  if (!url) return '';
  return url.replace('-large.', `-${size}.`).replace('-t50x50.', `-${size}.`);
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
): Promise<ScTrack[]> {
  const slug =
    genre && SC_GENRES.includes(genre as ScGenre)
      ? `soundcloud:genres:${GENRE_SLUGS[genre as ScGenre]}`
      : 'soundcloud:genres:all-music';
  const data = await fetchJson<{ collection?: { track?: ScTrack }[] }>(
    `${API_BASE}/charts?kind=${kind}&genre=${encodeURIComponent(slug)}&limit=${limit}`,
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
): Promise<ScTrack[]> {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
  });
  if (genre) params.set('filter.genre_or_tag', genre);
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
