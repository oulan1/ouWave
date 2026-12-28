import { getCachedLyrics, putCachedLyrics } from './db';

export type LyricsSyncMode = 'word' | 'line' | 'plain';

export interface LyricWord {
  time: number; // seconds
  text: string;
}

export interface LyricLine {
  time: number; // seconds (0 for plain)
  text: string;
  words?: LyricWord[];
}

export interface ParsedLyrics {
  mode: LyricsSyncMode;
  lines: LyricLine[];
  trackName: string;
  artistName: string;
  duration?: number;
  instrumental?: boolean;
}

export interface CleanTrackQuery {
  artist: string;
  title: string;
  rawQuery: string;
}

const NOISE_PATTERNS = [
  /\((?:prod\.?|produced\s+by|feat\.?|ft\.?|official\s*(?:audio|video|lyric\s*video|visualizer)|lyrics?|explicit|clean|bass\s*boosted|remaster(?:ed)?|slowed(?:\s*\+?\s*reverb)?|sped\s*up|nightcore)[^)]*\)/gi,
  /\[(?:prod\.?|produced\s+by|feat\.?|ft\.?|official\s*(?:audio|video|lyric\s*video|visualizer)|lyrics?|explicit|clean|bass\s*boosted|remaster(?:ed)?|free|dl|download)[^\]]*\]/gi,
  /\s+prod\.?\s+by\s+.+$/i,
  /\s+\|\s+.+$/,
];

function stripNoise(s: string): string {
  let out = s.trim();
  for (const re of NOISE_PATTERNS) {
    out = out.replace(re, ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * SoundCloud titles often embed "Artist - Track Title" (especially reuploads like "Benedixhion - Toxin" by "Dranceth").
 */
export function parseTrackQuery(rawTitle: string, uploaderName?: string): CleanTrackQuery {
  const cleanedTitle = stripNoise(rawTitle);
  const sepMatch = cleanedTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (sepMatch && sepMatch[1].trim().length >= 2 && sepMatch[2].trim().length >= 1) {
    const artist = stripNoise(sepMatch[1]);
    const title = stripNoise(sepMatch[2]);
    return {
      artist,
      title,
      rawQuery: `${artist} ${title}`.trim(),
    };
  }

  const artist = stripNoise(uploaderName ?? '');
  return {
    artist,
    title: cleanedTitle,
    rawQuery: `${artist} ${cleanedTitle}`.trim(),
  };
}

const LINE_TIME_RE = /^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/;
const WORD_TIME_RE = /<(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;

function toSeconds(minStr: string, secStr: string, fracStr?: string): number {
  const m = Number.parseInt(minStr, 10) || 0;
  const s = Number.parseInt(secStr, 10) || 0;
  let frac = 0;
  if (fracStr) {
    frac =
      fracStr.length === 1
        ? Number.parseInt(fracStr, 10) / 10
        : fracStr.length === 2
          ? Number.parseInt(fracStr, 10) / 100
          : Number.parseInt(fracStr.slice(0, 3), 10) / 1000;
  }
  return m * 60 + s + frac;
}

/** Unquotes a YAML single- or double-quoted scalar cleanly (preserving trailing spaces!). */
function unquoteYaml(raw: string): string {
  const s = raw.trim();
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return JSON.parse(s) as string;
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

/**
 * Parses LRCLIB's native `.lyricsfile.yaml` word-by-word sync format (zero external dependencies).
 * Example:
 * lines:
 * - text: I am alive
 *   start_ms: 3640
 *   words:
 *   - text: 'I '
 *     start_ms: 3640
 */
export function parseLyricsfileYaml(
  yaml?: string | null,
  meta?: { trackName?: string; artistName?: string; duration?: number; instrumental?: boolean },
): ParsedLyrics | null {
  if (!yaml || !yaml.trim()) return null;
  const rows = yaml.split(/\r?\n/);
  const lines: LyricLine[] = [];

  let inLines = false;
  let inWords = false;
  let currentLine: LyricLine | null = null;
  let currentWord: { text: string; time: number | null } | null = null;
  let hasWordSync = false;

  const commitWord = () => {
    if (currentLine && currentWord && currentWord.time !== null) {
      if (!currentLine.words) currentLine.words = [];
      currentLine.words.push({ text: currentWord.text, time: currentWord.time });
    }
    currentWord = null;
  };

  const commitLine = () => {
    commitWord();
    if (currentLine) {
      if (currentLine.words && currentLine.words.length >= 2) hasWordSync = true;
      lines.push(currentLine);
    }
    currentLine = null;
  };

  for (const row of rows) {
    if (!inLines) {
      if (/^lines:\s*$/.test(row.trim())) inLines = true;
      continue;
    }
    if (!row.trim()) continue;
    // New top-level key ends lines section
    if (/^[a-zA-Z_][\w-]*:/.test(row)) break;

    const lineStart = row.match(/^- text:\s*(.*)$/);
    if (lineStart) {
      commitLine();
      inWords = false;
      currentLine = { time: 0, text: unquoteYaml(lineStart[1]) };
      continue;
    }
    if (!currentLine) continue;

    const wordStart = row.match(/^\s{2,}-\s+text:\s*(.*)$/);
    if (inWords && wordStart) {
      commitWord();
      currentWord = { text: unquoteYaml(wordStart[1]), time: null };
      continue;
    }

    const startMsMatch = row.match(/^(\s*)start_ms:\s*(\d+)/);
    if (startMsMatch) {
      const sec = Number.parseInt(startMsMatch[2], 10) / 1000;
      if (inWords && currentWord && startMsMatch[1].length >= 4) {
        currentWord.time = sec;
      } else {
        currentLine.time = sec;
      }
      continue;
    }

    if (/^\s{2}words:\s*$/.test(row)) {
      inWords = true;
      continue;
    }
  }

  commitLine();

  if (lines.length === 0) return null;
  lines.sort((a, b) => a.time - b.time);

  return {
    mode: hasWordSync ? 'word' : 'line',
    lines,
    trackName: meta?.trackName ?? '',
    artistName: meta?.artistName ?? '',
    duration: meta?.duration,
    instrumental: Boolean(meta?.instrumental),
  };
}

/**
 * Parses LRCLIB `.lyricsfile.yaml` (word-synced!), LRC (line-synced), enhanced LRC, or plain lyrics.
 */
export function parseLyricsContent(
  syncedLyrics?: string | null,
  plainLyrics?: string | null,
  meta?: {
    trackName?: string;
    artistName?: string;
    duration?: number;
    instrumental?: boolean;
    lyricsfile?: string | null;
    hasWordSync?: boolean;
  },
): ParsedLyrics | null {
  // 1. Prefer LRCLIB's native word-by-word YAML lyricsfile when present!
  if (meta?.lyricsfile) {
    const parsedYaml = parseLyricsfileYaml(meta.lyricsfile, meta);
    if (parsedYaml && (parsedYaml.mode === 'word' || !syncedLyrics?.trim())) {
      return parsedYaml;
    }
  }

  const base = {
    trackName: meta?.trackName ?? '',
    artistName: meta?.artistName ?? '',
    duration: meta?.duration,
    instrumental: Boolean(meta?.instrumental),
  };

  if (syncedLyrics && syncedLyrics.trim()) {
    const rawLines = syncedLyrics.split(/\r?\n/);
    const lines: LyricLine[] = [];
    let hasWordSync = false;

    for (const raw of rawLines) {
      const m = raw.trim().match(LINE_TIME_RE);
      if (!m) continue;
      const lineTime = toSeconds(m[1], m[2], m[3]);
      const rest = m[4] ?? '';

      // Check for enhanced word-level timestamps: <00:12.34>hello <00:12.80>world
      WORD_TIME_RE.lastIndex = 0;
      const words: LyricWord[] = [];
      let wm: RegExpExecArray | null;
      while ((wm = WORD_TIME_RE.exec(rest)) !== null) {
        const wTime = toSeconds(wm[1], wm[2], wm[3]);
        const wText = wm[4];
        if (wText.trim()) {
          words.push({ time: wTime, text: wText.replace(/^\s+/, '') });
        }
      }

      if (words.length >= 2) {
        hasWordSync = true;
        // Preserve spacing cleanly by appending a space between ELRC word tokens
        const spaced = words.map((w, idx) =>
          idx < words.length - 1 && !/\s$/.test(w.text) ? { ...w, text: `${w.text} ` } : w,
        );
        lines.push({
          time: lineTime,
          text: spaced.map((w) => w.text).join('').replace(/\s+/g, ' ').trim(),
          words: spaced,
        });
      } else {
        const cleanText = rest.replace(/<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g, '').trim();
        lines.push({ time: lineTime, text: cleanText });
      }
    }

    if (lines.length > 0) {
      lines.sort((a, b) => a.time - b.time);
      return {
        ...base,
        mode: hasWordSync ? 'word' : 'line',
        lines,
      };
    }
  }

  if (plainLyrics && plainLyrics.trim()) {
    const lines = plainLyrics
      .split(/\r?\n/)
      .map((line) => ({ time: 0, text: line.trim() }));
    if (lines.some((l) => l.text.length > 0)) {
      return {
        ...base,
        mode: 'plain',
        lines,
      };
    }
  }

  return null;
}

export function findActiveLyricIndex(
  lyrics: ParsedLyrics | null,
  currentTimeSec: number,
): { lineIndex: number; wordIndex: number } {
  if (!lyrics || lyrics.mode === 'plain' || lyrics.lines.length === 0) {
    return { lineIndex: -1, wordIndex: -1 };
  }

  let lineIndex = -1;
  for (let i = 0; i < lyrics.lines.length; i += 1) {
    if (currentTimeSec >= lyrics.lines[i].time - 0.12) {
      lineIndex = i;
    } else {
      break;
    }
  }

  if (lineIndex === -1) return { lineIndex: -1, wordIndex: -1 };

  const line = lyrics.lines[lineIndex];
  if (lyrics.mode !== 'word' || !line.words || line.words.length === 0) {
    return { lineIndex, wordIndex: -1 };
  }

  let wordIndex = 0;
  for (let j = 0; j < line.words.length; j += 1) {
    if (currentTimeSec >= line.words[j].time - 0.05) {
      wordIndex = j;
    } else {
      break;
    }
  }
  return { lineIndex, wordIndex };
}

interface LrclibTrackResponse {
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  hasWordSync?: boolean;
  lyricsfile?: string | null;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const lyricsCache = new Map<string, ParsedLyrics | null>();
const inflight = new Map<string, Promise<ParsedLyrics | null>>();

function makeCacheKey(artist: string, title: string, durationSec?: number): string {
  return `${artist.toLowerCase()}|${title.toLowerCase()}|${Math.round(durationSec ?? 0)}`;
}

function storeCache(key: string, val: ParsedLyrics | null): void {
  if (lyricsCache.size > 100) {
    const oldest = lyricsCache.keys().next().value;
    if (oldest) lyricsCache.delete(oldest);
  }
  lyricsCache.set(key, val);
}

function pickBestSearchMatch(
  items: LrclibTrackResponse[],
  durationSec?: number,
): LrclibTrackResponse | null {
  const usable = items.filter((it) =>
    Boolean(it.lyricsfile?.trim() || it.syncedLyrics?.trim() || it.plainLyrics?.trim()),
  );
  if (usable.length === 0) return null;

  usable.sort((a, b) => {
    const aScore = a.hasWordSync && a.lyricsfile ? 4 : a.syncedLyrics?.trim() ? 2 : 0;
    const bScore = b.hasWordSync && b.lyricsfile ? 4 : b.syncedLyrics?.trim() ? 2 : 0;
    const aDurPenalty =
      durationSec && a.duration ? Math.min(3, Math.abs(a.duration - durationSec) / 8) : 0;
    const bDurPenalty =
      durationSec && b.duration ? Math.min(3, Math.abs(b.duration - durationSec) / 8) : 0;
    return bScore - bDurPenalty - (aScore - aDurPenalty);
  });

  return usable[0];
}

export async function fetchLrclibLyrics(
  rawTitle: string,
  uploaderName?: string,
  durationSec?: number,
): Promise<ParsedLyrics | null> {
  const query = parseTrackQuery(rawTitle, uploaderName);
  if (!query.title) return null;

  const key = makeCacheKey(query.artist, query.title, durationSec);
  if (lyricsCache.has(key)) return lyricsCache.get(key) ?? null;
  if (inflight.has(key)) return inflight.get(key)!;

  const task = (async (): Promise<ParsedLyrics | null> => {
    try {
      // 0. Check persistent IndexedDB LRU cache (300 tracks, 7-day TTL on misses)
      try {
        const persisted = await getCachedLyrics(key);
        if (persisted.hit) {
          storeCache(key, persisted.value);
          return persisted.value;
        }
      } catch {
        // Ignore IndexedDB errors in restricted/test contexts
      }

      // 1. Exact lookup via /api/get when artist + title exist
      if (query.artist && query.title) {
        const params = new URLSearchParams({
          artist_name: query.artist,
          track_name: query.title,
        });
        if (durationSec && durationSec > 10) {
          params.set('duration', String(Math.round(durationSec)));
        }
        const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`);
        if (res.ok) {
          const data = (await res.json()) as LrclibTrackResponse;
          const parsed = parseLyricsContent(data.syncedLyrics, data.plainLyrics, data);
          if (parsed) {
            storeCache(key, parsed);
            void putCachedLyrics(key, parsed).catch(() => {});
            return parsed;
          }
        }
      }

      // 2. Fallback fuzzy search via /api/search
      const searchQ = encodeURIComponent(query.rawQuery || query.title);
      const sRes = await fetch(`https://lrclib.net/api/search?q=${searchQ}`);
      if (sRes.ok) {
        const list = (await sRes.json()) as LrclibTrackResponse[];
        if (Array.isArray(list)) {
          const best = pickBestSearchMatch(list, durationSec);
          if (best) {
            const parsed = parseLyricsContent(best.syncedLyrics, best.plainLyrics, best);
            if (parsed) {
              storeCache(key, parsed);
              void putCachedLyrics(key, parsed).catch(() => {});
              return parsed;
            }
          }
        }
      }

      // 3. Last attempt: title-only search (useful when SC uploader is a reuploader channel!)
      if (query.artist && query.title !== query.rawQuery) {
        const tRes = await fetch(
          `https://lrclib.net/api/search?q=${encodeURIComponent(query.title)}`,
        );
        if (tRes.ok) {
          const list = (await tRes.json()) as LrclibTrackResponse[];
          if (Array.isArray(list)) {
            const best = pickBestSearchMatch(list, durationSec);
            if (best) {
              const parsed = parseLyricsContent(best.syncedLyrics, best.plainLyrics, best);
              if (parsed) {
                storeCache(key, parsed);
                void putCachedLyrics(key, parsed).catch(() => {});
                return parsed;
              }
            }
          }
        }
      }

      storeCache(key, null);
      void putCachedLyrics(key, null).catch(() => {});
      return null;
    } catch {
      return null;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}
