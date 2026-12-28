import type { ScUser, SessionInfo } from '../shared/types';

export type SessionListener = (session: SessionInfo) => void;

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

export class SessionCapture {
  private session: SessionInfo = {
    clientId: null,
    oauthToken: readOauthCookie(),
    currentUser: null,
  };
  private listener: SessionListener;
  private installed = false;
  private lastSerialized = '';

  constructor(listener: SessionListener) {
    this.listener = listener;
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

      if (looksLikeMeUrl(urlStr) && response.ok) {
        try {
          const clone = response.clone();
          const data = (await clone.json()) as Partial<ScUser>;
          self.updateUser(data);
        } catch {
          // Ignore parse errors
        }
      }

      return response;
    };

    // Wrap XMLHttpRequest passively
    const origOpen = XMLHttpRequest.prototype.open;
    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
    const xhrUrls = new WeakMap<XMLHttpRequest, string>();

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
