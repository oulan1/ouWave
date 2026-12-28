const artworkCache = new Map<string, string | null>();
const inflightRequests = new Map<string, Promise<string | null>>();

const NOISE_RE =
  /[\(\[\{](?:[^)\]}]*\b(?:prod\.?|sped\s*up|speed\s*up|slowed|reverb|nightcore|official|audio|video|lyrics?|remix\s*by|clean|explicit|hq|hd)\b[^)\]}]*|ft\.?[^)\]}]*|feat\.?[^)\]}]*)[\)\]\}]/gi;

export function cleanArtworkQuery(title: string, artist?: string): {
  title: string;
  artist: string;
  query: string;
} {
  const cleanTitle = (title ?? '')
    .replace(NOISE_RE, ' ')
    .replace(/\b(?:feat\.?|ft\.?)\s+[^-–—]+/gi, ' ')
    .replace(/[•|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let cleanArtist = (artist ?? '')
    .replace(/\b(?:official|music|records|vevo)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // If SC title is already formatted "Artist - Title" and artist looks like a re-uploader, keep the full pair cleanly
  let searchTitle = cleanTitle;
  const dashMatch = cleanTitle.match(/^(.{2,36}?)\s+[-–—]\s+(.{2,})$/);
  if (dashMatch) {
    cleanArtist = dashMatch[1].trim();
    searchTitle = dashMatch[2].trim();
  }

  const query = [cleanArtist, searchTitle].filter(Boolean).join(' ').trim();
  return { title: searchTitle, artist: cleanArtist, query };
}

function normToken(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function isGoodMatch(
  targetTitle: string,
  targetArtist: string,
  candTitle: string,
  candArtist: string,
): boolean {
  const tt = normToken(targetTitle);
  const ta = normToken(targetArtist);
  const ct = normToken(candTitle);
  const ca = normToken(candArtist);
  if (!tt || !ct) return false;

  const titleHit = ct === tt || ct.includes(tt) || tt.includes(ct);
  if (!titleHit) {
    const ttWords = tt.split(' ').filter((w) => w.length >= 3);
    if (ttWords.length === 0) return false;
    const overlap = ttWords.filter((w) => ct.includes(w)).length;
    if (overlap / ttWords.length < 0.6) return false;
  }

  if (!ta) return true;
  if (ca === ta || ca.includes(ta) || ta.includes(ca)) return true;
  // Title exact match is still acceptable for SoundCloud re-uploads (different uploader nick)
  return ct === tt && tt.length >= 4;
}

interface ItunesResult {
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
}

async function fetchFromItunes(
  targetTitle: string,
  targetArtist: string,
  query: string,
): Promise<string | null> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=5`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: ItunesResult[] };
    for (const item of data.results ?? []) {
      if (!item.artworkUrl100) continue;
      if (isGoodMatch(targetTitle, targetArtist, item.trackName ?? '', item.artistName ?? '')) {
        return item.artworkUrl100.replace('100x100bb', '300x300bb');
      }
    }
    return null;
  } catch {
    return null;
  }
}

interface DeezerTrack {
  title?: string;
  artist?: { name?: string };
  album?: { cover_medium?: string; cover_big?: string };
}

async function fetchFromDeezer(
  targetTitle: string,
  targetArtist: string,
  query: string,
): Promise<string | null> {
  try {
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=5`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: DeezerTrack[] };
    for (const item of data.data ?? []) {
      const cover = item.album?.cover_medium || item.album?.cover_big;
      if (!cover) continue;
      if (isGoodMatch(targetTitle, targetArtist, item.title ?? '', item.artist?.name ?? '')) {
        return cover;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function getCachedExternalArtwork(title: string, artist?: string): string | null | undefined {
  const { query } = cleanArtworkQuery(title, artist);
  if (!query) return null;
  return artworkCache.get(query.toLowerCase());
}

/**
 * Direct Apple Music (iTunes Search API) -> Deezer Search API lookup.
 * Intended for the MV3 background service worker (bypasses page CORS via host_permissions)
 * and unit tests.
 */
export async function fetchExternalArtworkDirect(
  title: string,
  artist?: string,
): Promise<string | null> {
  const parsed = cleanArtworkQuery(title, artist);
  if (!parsed.query) return null;

  const key = parsed.query.toLowerCase();
  if (artworkCache.has(key)) return artworkCache.get(key) ?? null;

  const existing = inflightRequests.get(key);
  if (existing) return existing;

  const task = (async () => {
    const fromApple = await fetchFromItunes(parsed.title, parsed.artist, parsed.query);
    if (fromApple) {
      artworkCache.set(key, fromApple);
      return fromApple;
    }
    const fromDeezer = await fetchFromDeezer(parsed.title, parsed.artist, parsed.query);
    artworkCache.set(key, fromDeezer);
    return fromDeezer;
  })().finally(() => {
    inflightRequests.delete(key);
  });

  inflightRequests.set(key, task);
  return task;
}

/**
 * Fallback cover lookup via public Apple Music (iTunes Search API) -> Deezer Search API.
 * In extension content scripts, proxies through background.js so api.deezer.com never hits CORS.
 */
export async function findExternalArtwork(title: string, artist?: string): Promise<string | null> {
  const parsed = cleanArtworkQuery(title, artist);
  if (!parsed.query) return null;

  const key = parsed.query.toLowerCase();
  if (artworkCache.has(key)) return artworkCache.get(key) ?? null;

  const existing = inflightRequests.get(key);
  if (existing) return existing;

  const useBackgroundProxy =
    typeof chrome !== 'undefined' &&
    typeof chrome.runtime?.sendMessage === 'function';

  if (!useBackgroundProxy) {
    return fetchExternalArtworkDirect(title, artist);
  }

  const task = (async () => {
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'FIND_EXTERNAL_ARTWORK',
        title,
        artist,
      })) as { url?: string | null } | null;
      const url = typeof res?.url === 'string' && res.url ? res.url : null;
      artworkCache.set(key, url);
      return url;
    } catch {
      artworkCache.set(key, null);
      return null;
    }
  })().finally(() => {
    inflightRequests.delete(key);
  });

  inflightRequests.set(key, task);
  return task;
}

export function clearArtworkFallbackCacheForTests(): void {
  artworkCache.clear();
  inflightRequests.clear();
}
