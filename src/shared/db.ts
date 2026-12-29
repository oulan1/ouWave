import { isDisplayableGenre } from './genres';
import type { ParsedLyrics } from './lyrics';
import { computeListeningStats } from './stats';
import {
  DEFAULT_WAVE_FILTERS,
  type BannedTrackRecord,
  type CachedArtworkRecord,
  type ListenEventRecord,
  type ListeningStatsSummary,
  type MutedArtistRecord,
  type ScScoringState,
  type SessionHistoryItem,
  type SmartMixId,
  type SmartMixRecord,
  type TrackHistoryRecord,
  type WaveDashboardData,
  type WaveFilters,
  type WeightRecord,
} from './types';

export const DB_NAME = 'ouwave_db';
export const DB_VERSION = 4;
export const MAX_SESSION_HISTORY = 200;
export const MAX_LYRICS_CACHE = 300;
export const NEGATIVE_LYRICS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SMART_MIX_TTL_MS = 24 * 60 * 60 * 1000;
export const WEEKLY_DECAY_FACTOR = 0.92;
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const RETENTION_35D_MS = 35 * 24 * 60 * 60 * 1000;

export interface CachedLyricsRecord {
  key: string;
  lyrics: ParsedLyrics | null;
  cachedAt: number;
  lastAccessedAt: number;
  expiresAt: number; // 0 for never-expiring found lyrics; >0 for negative miss TTL
}

export const STORES = {
  weightsArtists: 'weights_artists',
  weightsGenres: 'weights_genres',
  weightsTags: 'weights_tags',
  trackHistory: 'track_history',
  sessionHistory: 'session_history',
  bannedTracks: 'banned_tracks',
  mutedArtists: 'muted_artists',
  settings: 'settings',
  listenEvents: 'listen_events',
  artworkCache: 'artwork_cache',
  lyricsCache: 'lyrics_cache',
  smartMixes: 'smart_mixes',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.weightsArtists)) {
        db.createObjectStore(STORES.weightsArtists, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.weightsGenres)) {
        db.createObjectStore(STORES.weightsGenres, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.weightsTags)) {
        db.createObjectStore(STORES.weightsTags, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.trackHistory)) {
        db.createObjectStore(STORES.trackHistory, { keyPath: 'trackId' });
      }
      if (!db.objectStoreNames.contains(STORES.sessionHistory)) {
        const store = db.createObjectStore(STORES.sessionHistory, {
          keyPath: 'id',
          autoIncrement: true,
        });
        store.createIndex('playedAt', 'playedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.bannedTracks)) {
        db.createObjectStore(STORES.bannedTracks, { keyPath: 'trackId' });
      }
      if (!db.objectStoreNames.contains(STORES.mutedArtists)) {
        db.createObjectStore(STORES.mutedArtists, { keyPath: 'artistId' });
      }
      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.listenEvents)) {
        const le = db.createObjectStore(STORES.listenEvents, {
          keyPath: 'id',
          autoIncrement: true,
        });
        le.createIndex('ts', 'ts', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.artworkCache)) {
        db.createObjectStore(STORES.artworkCache, { keyPath: 'trackId' });
      }
      if (!db.objectStoreNames.contains(STORES.lyricsCache)) {
        const lc = db.createObjectStore(STORES.lyricsCache, { keyPath: 'key' });
        lc.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.smartMixes)) {
        db.createObjectStore(STORES.smartMixes, { keyPath: 'id' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function resetDbConnectionForTests(): void {
  dbPromise = null;
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.settings, 'readonly');
  const row = await reqToPromise<{ key: string; value: T } | undefined>(
    tx.objectStore(STORES.settings).get(key),
  );
  return row ? row.value : fallback;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.settings, 'readwrite');
  tx.objectStore(STORES.settings).put({ key, value });
  await txComplete(tx);
}

export async function getWaveFilters(): Promise<WaveFilters> {
  const saved = await getSetting<WaveFilters>('wave_filters', DEFAULT_WAVE_FILTERS);
  return {
    mood: saved.mood ?? 'default',
    activity: saved.activity ?? 'none',
    genres: Array.isArray(saved.genres) ? saved.genres : [],
    language: saved.language ?? 'any',
  };
}

export async function saveWaveFilters(filters: WaveFilters): Promise<void> {
  await setSetting('wave_filters', filters);
}

export async function addWeight(
  storeName: 'weights_artists' | 'weights_genres' | 'weights_tags',
  key: string,
  label: string,
  delta: number,
  capAbs?: number,
): Promise<number> {
  if (!key || delta === 0) return 0;
  if (storeName === 'weights_genres' && !isDisplayableGenre(key)) return 0;
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);
  const existing = await reqToPromise<WeightRecord | undefined>(store.get(key));
  let nextWeight = Math.round(((existing?.weight ?? 0) + delta) * 100) / 100;
  if (capAbs !== undefined && capAbs > 0) {
    nextWeight = Math.max(-capAbs, Math.min(capAbs, nextWeight));
  }
  store.put({
    key,
    label: label || existing?.label || key,
    weight: nextWeight,
    updatedAt: Date.now(),
  } satisfies WeightRecord);
  await txComplete(tx);
  return nextWeight;
}

export async function runV101WeightCleanup(): Promise<void> {
  const alreadyMigrated = await getSetting<boolean>('v101_weight_cleanup', false);
  if (alreadyMigrated) return;

  const db = await openDatabase();
  const weightStores = [STORES.weightsArtists, STORES.weightsGenres, STORES.weightsTags] as const;
  const tx = db.transaction([...weightStores, STORES.settings], 'readwrite');

  // Remove stale "Other" genre entries and gently downscale old inflated cold-start weights (÷8)
  const hadOldColdStart = await reqToPromise<{ key: string; value: boolean } | undefined>(
    tx.objectStore(STORES.settings).get('cold_start_seeded'),
  );

  for (const storeName of weightStores) {
    const store = tx.objectStore(storeName);
    const items = await reqToPromise<WeightRecord[]>(store.getAll());
    for (const item of items) {
      if (storeName === STORES.weightsGenres && !isDisplayableGenre(item.key)) {
        store.delete(item.key);
        continue;
      }
      if (hadOldColdStart?.value) {
        const scaled = Math.round((item.weight / 8) * 100) / 100;
        if (Math.abs(scaled) < 0.05) {
          store.delete(item.key);
        } else {
          store.put({ ...item, weight: scaled });
        }
      }
    }
  }

  tx.objectStore(STORES.settings).put({ key: 'v101_weight_cleanup', value: true });
  await txComplete(tx);
}

export async function runV103ColdStartBoost(): Promise<void> {
  const alreadyBoosted = await getSetting<boolean>('v103_cold_start_boost', false);
  if (alreadyBoosted) return;

  const db = await openDatabase();
  const weightStores = [STORES.weightsArtists, STORES.weightsGenres, STORES.weightsTags] as const;
  const tx = db.transaction([...weightStores, STORES.settings], 'readwrite');

  const hadCleanup = await reqToPromise<{ key: string; value: boolean } | undefined>(
    tx.objectStore(STORES.settings).get('v101_weight_cleanup'),
  );

  if (hadCleanup?.value) {
    for (const storeName of weightStores) {
      const store = tx.objectStore(storeName);
      const items = await reqToPromise<WeightRecord[]>(store.getAll());
      for (const item of items) {
        if (item.weight > 0 && item.weight < 2.5) {
          const boosted = Math.min(5.0, Math.round(item.weight * 2.5 * 100) / 100);
          store.put({ ...item, weight: boosted });
        }
      }
    }
  }

  tx.objectStore(STORES.settings).put({ key: 'v103_cold_start_boost', value: true });
  await txComplete(tx);
}

export async function upsertTrackHistory(record: TrackHistoryRecord): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.trackHistory, 'readwrite');
  tx.objectStore(STORES.trackHistory).put(record);
  await txComplete(tx);
}

export async function getTrackHistoryRecord(trackId: number): Promise<TrackHistoryRecord | undefined> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.trackHistory, 'readonly');
  return reqToPromise<TrackHistoryRecord | undefined>(
    tx.objectStore(STORES.trackHistory).get(trackId),
  );
}

export async function banTrack(record: BannedTrackRecord): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.bannedTracks, 'readwrite');
  tx.objectStore(STORES.bannedTracks).put(record);
  await txComplete(tx);
}

export async function unbanTrack(trackId: number): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.bannedTracks, 'readwrite');
  tx.objectStore(STORES.bannedTracks).delete(trackId);
  await txComplete(tx);
}

export async function recordArtistDislike(
  artistId: number,
  name: string,
  threshold = 3,
): Promise<MutedArtistRecord> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.mutedArtists, 'readwrite');
  const store = tx.objectStore(STORES.mutedArtists);
  const existing = await reqToPromise<MutedArtistRecord | undefined>(store.get(artistId));
  const dislikes = (existing?.dislikes ?? 0) + 1;
  const muted = Boolean(existing?.muted) || dislikes >= threshold;
  const updated: MutedArtistRecord = {
    artistId,
    name: name || existing?.name || String(artistId),
    dislikes,
    muted,
    mutedAt: muted ? existing?.mutedAt ?? Date.now() : undefined,
  };
  store.put(updated);
  await txComplete(tx);
  return updated;
}

export async function unmuteArtist(artistId: number): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.mutedArtists, 'readwrite');
  tx.objectStore(STORES.mutedArtists).delete(artistId);
  await txComplete(tx);
}

export async function pushSessionHistory(item: SessionHistoryItem): Promise<number[]> {
  const db = await openDatabase();
  const tx = db.transaction([STORES.sessionHistory, STORES.artworkCache], 'readwrite');
  const store = tx.objectStore(STORES.sessionHistory);
  const artStore = tx.objectStore(STORES.artworkCache);
  store.add(item);

  const evictedCandidates = new Set<number>();
  const deletedArtworkIds: number[] = [];

  await new Promise<void>((resolve, reject) => {
    const countReq = store.count();
    countReq.onerror = () => reject(countReq.error);
    countReq.onsuccess = () => {
      const count = countReq.result;
      if (count <= MAX_SESSION_HISTORY) {
        resolve();
        return;
      }
      let toDelete = count - MAX_SESSION_HISTORY;
      const cursorReq = store.openCursor();
      cursorReq.onerror = () => reject(cursorReq.error);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor && toDelete > 0) {
          const rec = cursor.value as SessionHistoryItem | undefined;
          if (rec?.trackId) evictedCandidates.add(rec.trackId);
          cursor.delete();
          toDelete -= 1;
          cursor.continue();
          return;
        }
        if (evictedCandidates.size === 0) {
          resolve();
          return;
        }
        const remReq = store.getAll();
        remReq.onerror = () => reject(remReq.error);
        remReq.onsuccess = () => {
          const remaining = remReq.result as SessionHistoryItem[];
          const keepIds = new Set(remaining.map((r) => r.trackId));
          for (const trackId of evictedCandidates) {
            if (!keepIds.has(trackId)) {
              artStore.delete(trackId);
              deletedArtworkIds.push(trackId);
            }
          }
          resolve();
        };
      };
    };
  });

  await txComplete(tx);
  return deletedArtworkIds;
}

export async function putCachedArtwork(record: CachedArtworkRecord): Promise<void> {
  if (!record.trackId) return;
  const db = await openDatabase();
  const tx = db.transaction(STORES.artworkCache, 'readwrite');
  tx.objectStore(STORES.artworkCache).put(record);
  await txComplete(tx);
}

export async function getCachedArtwork(trackId: number): Promise<CachedArtworkRecord | undefined> {
  if (!trackId) return undefined;
  const db = await openDatabase();
  const tx = db.transaction(STORES.artworkCache, 'readonly');
  return reqToPromise<CachedArtworkRecord | undefined>(
    tx.objectStore(STORES.artworkCache).get(trackId),
  );
}

export async function getAllCachedArtworks(): Promise<Map<number, CachedArtworkRecord>> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.artworkCache, 'readonly');
  const rows = await reqToPromise<CachedArtworkRecord[]>(
    tx.objectStore(STORES.artworkCache).getAll(),
  );
  const map = new Map<number, CachedArtworkRecord>();
  for (const row of rows) {
    if (row?.trackId) map.set(row.trackId, row);
  }
  return map;
}

export async function getSessionHistory(limit = MAX_SESSION_HISTORY): Promise<SessionHistoryItem[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.sessionHistory, 'readonly');
  const all = await reqToPromise<SessionHistoryItem[]>(
    tx.objectStore(STORES.sessionHistory).getAll(),
  );
  return all.sort((a, b) => b.playedAt - a.playedAt).slice(0, limit);
}

export async function applyWeeklyDecayIfDue(now = Date.now()): Promise<boolean> {
  const lastDecayAt = await getSetting<number>('last_decay_at', 0);
  if (lastDecayAt === 0) {
    await setSetting('last_decay_at', now);
    return false;
  }
  if (now - lastDecayAt < WEEK_MS) return false;

  const db = await openDatabase();
  const weightStores = [STORES.weightsArtists, STORES.weightsGenres, STORES.weightsTags] as const;
  const tx = db.transaction([...weightStores, STORES.settings], 'readwrite');

  for (const storeName of weightStores) {
    const store = tx.objectStore(storeName);
    const items = await reqToPromise<WeightRecord[]>(store.getAll());
    for (const item of items) {
      const decayed = Math.round(item.weight * WEEKLY_DECAY_FACTOR * 100) / 100;
      if (Math.abs(decayed) < 0.05) {
        store.delete(item.key);
      } else {
        store.put({ ...item, weight: decayed, updatedAt: now });
      }
    }
  }
  tx.objectStore(STORES.settings).put({ key: 'last_decay_at', value: now });
  await txComplete(tx);
  return true;
}

export async function loadScoringState(): Promise<ScScoringState> {
  const db = await openDatabase();
  const tx = db.transaction(
    [
      STORES.weightsArtists,
      STORES.weightsGenres,
      STORES.weightsTags,
      STORES.trackHistory,
      STORES.sessionHistory,
      STORES.bannedTracks,
      STORES.mutedArtists,
    ],
    'readonly',
  );

  const [artists, genres, tags, history, session, banned, muted] = await Promise.all([
    reqToPromise<WeightRecord[]>(tx.objectStore(STORES.weightsArtists).getAll()),
    reqToPromise<WeightRecord[]>(tx.objectStore(STORES.weightsGenres).getAll()),
    reqToPromise<WeightRecord[]>(tx.objectStore(STORES.weightsTags).getAll()),
    reqToPromise<TrackHistoryRecord[]>(tx.objectStore(STORES.trackHistory).getAll()),
    reqToPromise<SessionHistoryItem[]>(tx.objectStore(STORES.sessionHistory).getAll()),
    reqToPromise<BannedTrackRecord[]>(tx.objectStore(STORES.bannedTracks).getAll()),
    reqToPromise<MutedArtistRecord[]>(tx.objectStore(STORES.mutedArtists).getAll()),
  ]);

  const artistWeights = new Map<number, number>();
  for (const a of artists) {
    const id = Number(a.key);
    if (Number.isFinite(id)) artistWeights.set(id, a.weight);
  }

  const genreWeights = new Map<string, number>();
  for (const g of genres) genreWeights.set(g.key, g.weight);

  const tagWeights = new Map<string, number>();
  for (const t of tags) tagWeights.set(t.key, t.weight);

  const trackHistory = new Map<number, TrackHistoryRecord>();
  const likedTrackIds = new Set<number>();
  for (const h of history) {
    trackHistory.set(h.trackId, h);
    if (h.liked) likedTrackIds.add(h.trackId);
  }

  const sessionHistoryTrackIds = new Set<number>(session.map((s) => s.trackId));
  const bannedTrackIds = new Set<number>(banned.map((b) => b.trackId));
  const mutedArtistIds = new Set<number>(muted.filter((m) => m.muted).map((m) => m.artistId));

  return {
    artistWeights,
    genreWeights,
    tagWeights,
    trackHistory,
    bannedTrackIds,
    mutedArtistIds,
    likedTrackIds,
    sessionHistoryTrackIds,
  };
}

export async function getWaveDashboardData(): Promise<WaveDashboardData> {
  const db = await openDatabase();
  const tx = db.transaction(
    [
      STORES.weightsGenres,
      STORES.weightsArtists,
      STORES.weightsTags,
      STORES.mutedArtists,
      STORES.bannedTracks,
    ],
    'readonly',
  );

  const [genres, artists, tags, muted, banned] = await Promise.all([
    reqToPromise<WeightRecord[]>(tx.objectStore(STORES.weightsGenres).getAll()),
    reqToPromise<WeightRecord[]>(tx.objectStore(STORES.weightsArtists).getAll()),
    reqToPromise<WeightRecord[]>(tx.objectStore(STORES.weightsTags).getAll()),
    reqToPromise<MutedArtistRecord[]>(tx.objectStore(STORES.mutedArtists).getAll()),
    reqToPromise<BannedTrackRecord[]>(tx.objectStore(STORES.bannedTracks).getAll()),
  ]);

  const sortDesc = (a: WeightRecord, b: WeightRecord) => b.weight - a.weight;
  const sortAsc = (a: WeightRecord, b: WeightRecord) => a.weight - b.weight;

  const cleanGenres = genres.filter((g) => isDisplayableGenre(g.key));

  // Deduplicate artists with identical nicknames (e.g., main + reupload accounts): keep single entry with highest |weight|
  const dedupedArtistsMap = new Map<string, WeightRecord>();
  for (const a of artists) {
    const normName = (a.label || a.key).trim().toLowerCase();
    if (!normName) continue;
    const prev = dedupedArtistsMap.get(normName);
    if (!prev || Math.abs(a.weight) > Math.abs(prev.weight)) {
      dedupedArtistsMap.set(normName, a);
    }
  }
  const uniqueArtists = [...dedupedArtistsMap.values()];

  return {
    genresTop: cleanGenres.filter((g) => g.weight > 0).sort(sortDesc).slice(0, 10),
    genresBottom: cleanGenres.filter((g) => g.weight < 0).sort(sortAsc).slice(0, 10),
    artistsTop: uniqueArtists.filter((a) => a.weight > 0).sort(sortDesc).slice(0, 10),
    artistsBottom: uniqueArtists.filter((a) => a.weight < 0).sort(sortAsc).slice(0, 10),
    tagsTop: tags.filter((t) => t.weight > 0).sort(sortDesc).slice(0, 10),
    tagsBottom: tags.filter((t) => t.weight < 0).sort(sortAsc).slice(0, 10),
    mutedArtists: muted.filter((m) => m.muted).sort((a, b) => (b.mutedAt ?? 0) - (a.mutedAt ?? 0)),
    bannedTracks: banned.sort((a, b) => b.bannedAt - a.bannedAt),
  };
}

export async function recordListenEvent(
  event: Omit<ListenEventRecord, 'id' | 'ts' | 'hour'> & { ts?: number },
): Promise<void> {
  if (!Number.isFinite(event.seconds) || event.seconds < 5) return;
  const ts = event.ts ?? Date.now();
  const row: ListenEventRecord = {
    ts,
    hour: new Date(ts).getHours(),
    seconds: Math.round(event.seconds),
    artist: event.artist,
    genre: event.genre,
    source: event.source,
  };
  const db = await openDatabase();
  const tx = db.transaction(STORES.listenEvents, 'readwrite');
  const store = tx.objectStore(STORES.listenEvents);
  store.add(row);

  // Lazy prune events older than 35 days so IndexedDB stays tiny
  const cutoff = ts - RETENTION_35D_MS;
  const idx = store.index('ts');
  const range = IDBKeyRange.upperBound(cutoff);
  await new Promise<void>((resolve) => {
    const req = idx.openCursor(range);
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      } else {
        resolve();
      }
    };
    req.onerror = () => resolve();
  });
  await txComplete(tx);
}

export async function getListeningStatsSummary(now = Date.now()): Promise<ListeningStatsSummary> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.listenEvents, 'readonly');
  const all = await reqToPromise<ListenEventRecord[]>(
    tx.objectStore(STORES.listenEvents).getAll(),
  );
  return computeListeningStats(all, now);
}

export interface TasteBaseline {
  updatedAt: number;
  hasReposts?: boolean;
  likedTrackIds: number[];
  seedTrackIds: number[];
  artists: { key: string; label: string; weight: number }[];
  genres: { key: string; label: string; weight: number }[];
  tags: { key: string; label: string; weight: number }[];
}

export async function getTasteBaseline(): Promise<TasteBaseline | null> {
  return getSetting<TasteBaseline | null>('taste_baseline', null);
}

export async function saveTasteBaseline(baseline: TasteBaseline): Promise<void> {
  await setSetting('taste_baseline', baseline);
}

export async function applyTasteBaseline(
  baseline: TasteBaseline,
  replaceWeights: boolean,
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(
    [
      STORES.weightsArtists,
      STORES.weightsGenres,
      STORES.weightsTags,
      STORES.trackHistory,
      STORES.settings,
    ],
    'readwrite',
  );
  const now = Date.now();
  const settingsStore = tx.objectStore(STORES.settings);
  settingsStore.put({ key: 'taste_baseline', value: baseline });
  settingsStore.put({ key: 'cold_start_seeded', value: true });

  if (replaceWeights) {
    const wa = tx.objectStore(STORES.weightsArtists);
    const wg = tx.objectStore(STORES.weightsGenres);
    const wt = tx.objectStore(STORES.weightsTags);
    for (const a of baseline.artists) {
      wa.put({ key: a.key, label: a.label, weight: a.weight, updatedAt: now });
    }
    for (const g of baseline.genres) {
      if (!isDisplayableGenre(g.key)) continue;
      wg.put({ key: g.key, label: g.label, weight: g.weight, updatedAt: now });
    }
    for (const t of baseline.tags) {
      wt.put({ key: t.key, label: t.label, weight: t.weight, updatedAt: now });
    }
  }

  const th = tx.objectStore(STORES.trackHistory);
  for (const trackId of baseline.likedTrackIds) {
    const existing = await reqToPromise<TrackHistoryRecord | undefined>(th.get(trackId));
    if (!existing) {
      th.put({
        trackId,
        artistId: 0,
        genre: '',
        playedAt: 0,
        cooldownUntil: 0,
        liked: true,
      });
    } else if (!existing.liked) {
      th.put({ ...existing, liked: true });
    }
  }

  await txComplete(tx);
}

export async function clearSessionHistory(): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORES.sessionHistory, STORES.artworkCache], 'readwrite');
  tx.objectStore(STORES.sessionHistory).clear();
  tx.objectStore(STORES.artworkCache).clear();
  await txComplete(tx);
}

export async function getCachedLyrics(
  key: string,
  now = Date.now(),
): Promise<{ hit: boolean; value: ParsedLyrics | null }> {
  if (!key) return { hit: false, value: null };
  const db = await openDatabase();
  const tx = db.transaction(STORES.lyricsCache, 'readwrite');
  const store = tx.objectStore(STORES.lyricsCache);
  const rec = await reqToPromise<CachedLyricsRecord | undefined>(store.get(key));
  if (!rec) {
    await txComplete(tx);
    return { hit: false, value: null };
  }
  if (rec.expiresAt > 0 && rec.expiresAt <= now) {
    store.delete(key);
    await txComplete(tx);
    return { hit: false, value: null };
  }
  // Touch LRU timestamp
  store.put({ ...rec, lastAccessedAt: now });
  await txComplete(tx);
  return { hit: true, value: rec.lyrics };
}

export async function putCachedLyrics(
  key: string,
  lyrics: ParsedLyrics | null,
  now = Date.now(),
): Promise<void> {
  if (!key) return;
  const db = await openDatabase();
  const tx = db.transaction(STORES.lyricsCache, 'readwrite');
  const store = tx.objectStore(STORES.lyricsCache);
  const record: CachedLyricsRecord = {
    key,
    lyrics,
    cachedAt: now,
    lastAccessedAt: now,
    expiresAt: lyrics ? 0 : now + NEGATIVE_LYRICS_TTL_MS,
  };
  store.put(record);

  await new Promise<void>((resolve, reject) => {
    const countReq = store.count();
    countReq.onerror = () => reject(countReq.error);
    countReq.onsuccess = () => {
      const count = countReq.result;
      if (count <= MAX_LYRICS_CACHE) {
        resolve();
        return;
      }
      let toDelete = count - MAX_LYRICS_CACHE;
      const idx = store.index('lastAccessedAt');
      const cursorReq = idx.openCursor();
      cursorReq.onerror = () => reject(cursorReq.error);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor && toDelete > 0) {
          cursor.delete();
          toDelete -= 1;
          cursor.continue();
        } else {
          resolve();
        }
      };
    };
  });

  await txComplete(tx);
}

export async function clearLyricsCache(): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.lyricsCache, 'readwrite');
  tx.objectStore(STORES.lyricsCache).clear();
  await txComplete(tx);
}

export async function getSmartMix(id: SmartMixId): Promise<SmartMixRecord | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.smartMixes, 'readonly');
  const rec = await reqToPromise<SmartMixRecord | undefined>(
    tx.objectStore(STORES.smartMixes).get(id),
  );
  return rec ?? null;
}

export async function saveSmartMix(mix: SmartMixRecord): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.smartMixes, 'readwrite');
  tx.objectStore(STORES.smartMixes).put(mix);
  await txComplete(tx);
}

const WALLPAPER_SETTINGS_KEY = 'custom_wallpaper_data_url';
const WALLPAPER_MEDIA_KEY = 'custom_wallpaper_media';

export interface StoredWallpaperMedia {
  blob?: Blob;
  dataUrl?: string;
  mimeType: string;
  isVideo: boolean;
}

export async function saveCustomWallpaper(dataUrl: string): Promise<void> {
  await setSetting(WALLPAPER_SETTINGS_KEY, dataUrl);
  await setSetting(WALLPAPER_MEDIA_KEY, null);
}

export async function saveCustomWallpaperMedia(
  blob: Blob,
  mimeType: string,
): Promise<void> {
  const isVideo = mimeType.startsWith('video/');
  await setSetting<StoredWallpaperMedia>(WALLPAPER_MEDIA_KEY, {
    blob,
    mimeType,
    isVideo,
  });
  await setSetting(WALLPAPER_SETTINGS_KEY, '');
}

export async function getCustomWallpaperMedia(): Promise<StoredWallpaperMedia | null> {
  const media = await getSetting<StoredWallpaperMedia | null>(WALLPAPER_MEDIA_KEY, null);
  if (media && (media.blob || media.dataUrl)) return media;
  const legacy = await getSetting<string>(WALLPAPER_SETTINGS_KEY, '');
  if (legacy) {
    return {
      dataUrl: legacy,
      mimeType: legacy.startsWith('data:image/gif') ? 'image/gif' : 'image/jpeg',
      isVideo: legacy.startsWith('data:video/'),
    };
  }
  return null;
}

export async function getCustomWallpaper(): Promise<string> {
  return getSetting<string>(WALLPAPER_SETTINGS_KEY, '');
}

export async function clearCustomWallpaper(): Promise<void> {
  await setSetting(WALLPAPER_SETTINGS_KEY, '');
  await setSetting(WALLPAPER_MEDIA_KEY, null);
}

export async function resetAllWaveData(options?: { preserveBaseline?: boolean }): Promise<void> {
  const db = await openDatabase();
  // Preserve cached lyrics across wave resets so karaoke stays instant
  const storeNames = Object.values(STORES).filter((s) => s !== STORES.lyricsCache);
  const tx = db.transaction(storeNames, 'readwrite');
  const preserveBaseline = Boolean(options?.preserveBaseline);

  let savedBaseline: TasteBaseline | null = null;
  if (preserveBaseline) {
    const row = await reqToPromise<{ key: string; value: TasteBaseline } | undefined>(
      tx.objectStore(STORES.settings).get('taste_baseline'),
    );
    savedBaseline = row?.value ?? null;
  }

  for (const name of storeNames) {
    tx.objectStore(name).clear();
  }

  if (savedBaseline) {
    const now = Date.now();
    const settingsStore = tx.objectStore(STORES.settings);
    settingsStore.put({ key: 'taste_baseline', value: savedBaseline });
    settingsStore.put({ key: 'cold_start_seeded', value: true });

    const wa = tx.objectStore(STORES.weightsArtists);
    const wg = tx.objectStore(STORES.weightsGenres);
    const wt = tx.objectStore(STORES.weightsTags);
    const th = tx.objectStore(STORES.trackHistory);

    for (const a of savedBaseline.artists) {
      wa.put({ key: a.key, label: a.label, weight: a.weight, updatedAt: now });
    }
    for (const g of savedBaseline.genres) {
      if (!isDisplayableGenre(g.key)) continue;
      wg.put({ key: g.key, label: g.label, weight: g.weight, updatedAt: now });
    }
    for (const t of savedBaseline.tags) {
      wt.put({ key: t.key, label: t.label, weight: t.weight, updatedAt: now });
    }
    for (const trackId of savedBaseline.likedTrackIds) {
      th.put({
        trackId,
        artistId: 0,
        genre: '',
        playedAt: 0,
        cooldownUntil: 0,
        liked: true,
      });
    }
  }

  await txComplete(tx);
}
