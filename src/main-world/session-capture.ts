import type { ScTrack, ScUser, SessionInfo } from '../shared/types';

export type SessionListener = (session: SessionInfo) => void;
export type TracksSeenListener = (tracks: Partial<ScTrack>[]) => void;
export type NativeLikeListener = (trackId: number, liked: boolean) => void;

const TRACK_LIKE_RE = /\/users\/\d+\/track_likes\/(\d+)/;

function extractSlimTrack(obj: unknown): Partial<ScTrack> | null {
  if (!obj || typeof obj !== 'object') return null;
  const o = obj as Record<string, unknown>;
  if (o.kind !== 'track' && typeof o.duration !== 'number') return null;
  if (typeof o.id !== 'number' || typeof o.title !== 'string') return null;
  const user = o.user as Record<string, unknown> | undefined;
  if (!user || typeof user.id !== 'number') return null;
  return {
    id: o.id,
    title: o.title,
    user_id: typeof o.user_id === 'number' ? o.user_id : user.id,
    user: {
      id: user.id,
      username: typeof user.username === 'string' ? user.username : '',
      permalink_url: typeof user.permalink_url === 'string' ? user.permalink_url : undefined,
    },
    genre: typeof o.genre === 'string' ? o.genre : '',
    tag_list: typeof o.tag_list === 'string' ? o.tag_list : '',
    duration: typeof o.duration === 'number' ? o.duration : 0,
    artwork_url: typeof o.artwork_url === 'string' ? o.artwork_url : null,
    permalink_url: typeof o.permalink_url === 'string' ? o.permalink_url : '',
  };
}

function harvestTracks(data: unknown): Partial<ScTrack>[] {
  const out: Partial<ScTrack>[] = [];
  const push = (item: unknown) => {
    const slim = extractSlimTrack(item);
    if (slim) out.push(slim);
  };
  if (Array.isArray(data)) {
    for (const el of data.slice(0, 40)) {
      push(el);
      if (el && typeof el === 'object' && 'track' in el) push((el as Record<string, unknown>).track);
    }
  } else if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    push(rec);
    if (Array.isArray(rec.collection)) {
      for (const el of rec.collection.slice(0, 40)) {
        push(el);
        if (el && typeof el === 'object' && 'track' in el) {
          push((el as Record<string, unknown>).track);
        }
      }
    }
  }
  return out;
}

function readOauthCookie(): string | null {
  try {
    const match = document.cookie.match(/(?:^|;\s*)oauth_token=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function extractClientId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl, location.origin);
    if (!u.hostname.includes('soundcloud.com')) return null;
    return u.searchParams.get('client_id');
  } catch {
    return null;
  }
}

function extractOauth(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^OAuth\s+/i.test(trimmed)) return trimmed.replace(/^OAuth\s+/i, '');
  if (/^Bearer\s+/i.test(trimmed)) return trimmed.replace(/^Bearer\s+/i, '');
  return null;
}

function looksLikeMeUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl, location.origin);
    return u.hostname === 'api-v2.soundcloud.com' && (u.pathname === '/me' || u.pathname === '/me/');
  } catch {
    return false;
  }
}

export interface WavePlayHistoryEntry {
  played_at: number;
  track_id: number;
  track_urn: string;
  track: ScTrack;
}

const PLAY_HISTORY_RE = /api-v2\.soundcloud\.com\/me\/play-history(?:\/tracks)?(?:\?|$)/;

function isFirstPagePlayHistoryUrl(rawUrl: string): boolean {
  if (!PLAY_HISTORY_RE.test(rawUrl)) return false;
  try {
    const u = new URL(rawUrl, location.origin);
    return !u.searchParams.has('offset');
  } catch {
    return !rawUrl.includes('offset=');
  }
}

function mergePlayHistoryPayload(
  rawJson: unknown,
  extras: WavePlayHistoryEntry[],
): unknown {
  if (!rawJson || typeof rawJson !== 'object' || extras.length === 0) return rawJson;
  const obj = rawJson as {
    collection?: {
      played_at?: number;
      track_id?: number;
      track_urn?: string;
      track?: { id?: number };
    }[];
  };
  if (!Array.isArray(obj.collection)) return rawJson;

  const byId = new Map<
    number,
    { played_at?: number; track_id?: number; track_urn?: string; track?: { id?: number } }
  >();
  for (const row of obj.collection) {
    const id = row?.track_id ?? row?.track?.id;
    if (typeof id === 'number') byId.set(id, row);
  }
  for (const extra of extras) {
    const existing = byId.get(extra.track_id);
    if (!existing || extra.played_at > (existing.played_at ?? 0)) {
      byId.set(extra.track_id, {
        played_at: extra.played_at,
        track_id: extra.track_id,
        track_urn: extra.track_urn,
        track: extra.track,
      });
    }
  }
  const merged = [...byId.values()].sort(
    (a, b) => (b.played_at ?? 0) - (a.played_at ?? 0),
  );
  return { ...obj, collection: merged };
}

export class SessionCapture {
  private session: SessionInfo = {
    clientId: null,
    oauthToken: readOauthCookie(),
    currentUser: null,
  };
  private listener: SessionListener;
  private onTracksSeen?: TracksSeenListener;
  private onNativeLike?: NativeLikeListener;
  private waveHistoryEntries: WavePlayHistoryEntry[] = [];
  private installed = false;
  private lastSerialized = '';

  constructor(
    listener: SessionListener,
    opts?: { onTracksSeen?: TracksSeenListener; onNativeLike?: NativeLikeListener },
  ) {
    this.listener = listener;
    this.onTracksSeen = opts?.onTracksSeen;
    this.onNativeLike = opts?.onNativeLike;
  }

  setWaveHistoryEntries(entries: WavePlayHistoryEntry[]): void {
    this.waveHistoryEntries = Array.isArray(entries) ? entries.slice(0, 40) : [];
  }

  getSession(): SessionInfo {
    return this.session;
  }

  private emitIfChanged(): void {
    const serialized = JSON.stringify({
      c: this.session.clientId,
      o: this.session.oauthToken ? 'set' : null,
      u: this.session.currentUser?.id ?? null,
    });
    if (serialized === this.lastSerialized) return;
    this.lastSerialized = serialized;
    this.listener({ ...this.session });
  }

  private updateFromHeaders(headers: HeadersInit | undefined): void {
    if (!headers) return;
    let auth: string | null = null;
    if (headers instanceof Headers) {
      auth = headers.get('Authorization') ?? headers.get('authorization');
    } else if (Array.isArray(headers)) {
      const pair = headers.find(([k]) => k.toLowerCase() === 'authorization');
      auth = pair ? pair[1] : null;
    } else {
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() === 'authorization') {
          auth = v;
          break;
        }
      }
    }
    const token = extractOauth(auth);
    if (token && token !== this.session.oauthToken) {
      this.session.oauthToken = token;
      this.emitIfChanged();
    }
  }

  private updateUser(user: Partial<ScUser>): void {
    if (typeof user?.id !== 'number') return;
    this.session.currentUser = {
      id: user.id,
      username: typeof user.username === 'string' ? user.username : '',
      permalink_url: user.permalink_url,
      avatar_url: user.avatar_url,
    };
    this.emitIfChanged();
  }

  install(): void {
    if (this.installed) return;
    this.installed = true;

    // Emit cookie session if present
    if (this.session.oauthToken) {
      this.emitIfChanged();
    }

    const self = this;

    // Wrap fetch passively
    const origFetch = window.fetch.bind(window);
    window.fetch = async function patchedFetch(
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> {
      const urlStr =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      const cid = extractClientId(urlStr);
      if (cid && cid !== self.session.clientId) {
        self.session.clientId = cid;
        self.emitIfChanged();
      }

      if (init?.headers) self.updateFromHeaders(init.headers);
      if (input instanceof Request) self.updateFromHeaders(input.headers);

      const response = await origFetch(input, init);

      // Detect native SC Like/Unlike actions passively
      if (self.onNativeLike && urlStr.includes('api-v2.soundcloud.com')) {
        const likeMatch = urlStr.match(TRACK_LIKE_RE);
        if (likeMatch && response.ok) {
          const method = (
            init?.method ??
            (input instanceof Request ? input.method : 'GET')
          ).toUpperCase();
          if (method === 'PUT') self.onNativeLike(Number(likeMatch[1]), true);
          else if (method === 'DELETE') self.onNativeLike(Number(likeMatch[1]), false);
        }
      }

      // Merge genuine My Wave listens directly into SoundCloud's native GET /me/play-history/tracks
      const reqMethod = (
        init?.method ??
        (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      if (
        reqMethod === 'GET' &&
        response.ok &&
        self.waveHistoryEntries.length > 0 &&
        isFirstPagePlayHistoryUrl(urlStr)
      ) {
        try {
          const ct = response.headers.get('content-type') ?? '';
          if (ct.includes('json')) {
            const json = await response.clone().json();
            const merged = mergePlayHistoryPayload(json, self.waveHistoryEntries);
            const headers = new Headers(response.headers);
            headers.delete('content-length');
            return new Response(JSON.stringify(merged), {
              status: response.status,
              statusText: response.statusText,
              headers,
            });
          }
        } catch {
          // Return original response untouched on any error
        }
      }

      if (looksLikeMeUrl(urlStr) && response.ok) {
        try {
          const clone = response.clone();
          const data = (await clone.json()) as Partial<ScUser>;
          self.updateUser(data);
        } catch {
          // Ignore parse errors
        }
      } else if (
        self.onTracksSeen &&
        response.ok &&
        urlStr.includes('api-v2.soundcloud.com') &&
        /\/(tracks|resolve|search|charts|likes|related|stream|playlists)/.test(urlStr)
      ) {
        try {
          const ct = response.headers.get('content-type') ?? '';
          if (ct.includes('json')) {
            const clone = response.clone();
            void clone
              .json()
              .then((json) => {
                const tracks = harvestTracks(json);
                if (tracks.length > 0) self.onTracksSeen?.(tracks);
              })
              .catch(() => {});
          }
        } catch {
          // Ignore
        }
      }

      return response;
    };

    // Wrap XMLHttpRequest passively + merge My Wave plays synchronously before SC reads response
    const origOpen = XMLHttpRequest.prototype.open;
    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
    const xhrUrls = new WeakMap<XMLHttpRequest, string>();
    const playHistoryXhrs = new WeakSet<XMLHttpRequest>();
    const mergedCache = new WeakMap<XMLHttpRequest, string>();

    const textDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
    const respDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');

    const getMergedForXhr = (xhr: XMLHttpRequest, raw: string): string => {
      const cached = mergedCache.get(xhr);
      if (cached !== undefined) return cached;
      if (self.waveHistoryEntries.length === 0) return raw;
      try {
        const parsed = JSON.parse(raw);
        const merged = JSON.stringify(
          mergePlayHistoryPayload(parsed, self.waveHistoryEntries),
        );
        mergedCache.set(xhr, merged);
        return merged;
      } catch {
        return raw;
      }
    };

    if (textDesc?.get) {
      const origTextGet = textDesc.get;
      Object.defineProperty(XMLHttpRequest.prototype, 'responseText', {
        configurable: true,
        enumerable: textDesc.enumerable ?? true,
        get() {
          const raw = origTextGet.call(this);
          if (
            playHistoryXhrs.has(this) &&
            this.readyState === 4 &&
            this.status >= 200 &&
            this.status < 300 &&
            typeof raw === 'string'
          ) {
            return getMergedForXhr(this, raw);
          }
          return raw;
        },
      });
    }

    if (respDesc?.get) {
      const origRespGet = respDesc.get;
      Object.defineProperty(XMLHttpRequest.prototype, 'response', {
        configurable: true,
        enumerable: respDesc.enumerable ?? true,
        get() {
          const raw = origRespGet.call(this);
          if (
            playHistoryXhrs.has(this) &&
            this.readyState === 4 &&
            this.status >= 200 &&
            this.status < 300
          ) {
            if (typeof raw === 'string') {
              return getMergedForXhr(this, raw);
            }
            if (raw && typeof raw === 'object' && this.responseType === 'json') {
              return mergePlayHistoryPayload(raw, self.waveHistoryEntries);
            }
          }
          return raw;
        },
      });
    }

    XMLHttpRequest.prototype.open = function patchedOpen(
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null,
    ): void {
      const urlStr = typeof url === 'string' ? url : url.toString();
      xhrUrls.set(this, urlStr);
      const cid = extractClientId(urlStr);
      if (cid && cid !== self.session.clientId) {
        self.session.clientId = cid;
        self.emitIfChanged();
      }

      if (looksLikeMeUrl(urlStr)) {
        this.addEventListener(
          'load',
          () => {
            if (this.status >= 200 && this.status < 300) {
              try {
                const parsed = JSON.parse(this.responseText) as Partial<ScUser>;
                self.updateUser(parsed);
              } catch {
                // Ignore
              }
            }
          },
          { once: true },
        );
      } else if (
        method.toUpperCase() === 'GET' &&
        isFirstPagePlayHistoryUrl(urlStr)
      ) {
        playHistoryXhrs.add(this);
        mergedCache.delete(this);
      }

      origOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
    };

    XMLHttpRequest.prototype.setRequestHeader = function patchedSetHeader(
      this: XMLHttpRequest,
      name: string,
      value: string,
    ): void {
      if (name.toLowerCase() === 'authorization') {
        const urlStr = xhrUrls.get(this) ?? '';
        if (!urlStr || urlStr.includes('soundcloud.com')) {
          const token = extractOauth(value);
          if (token && token !== self.session.oauthToken) {
            self.session.oauthToken = token;
            self.emitIfChanged();
          }
        }
      }
      origSetHeader.call(this, name, value);
    };
  }
}
