import { SourceBufferTrimmer } from './source-buffer-trimmer';
import { SessionCapture } from './session-capture';
import { NativeEqBridge } from './native-eq-bridge';
import { playTrackInNativeSc } from './native-player-controller';
import type { EqualizerSettings, MemoryStats, ScTrack } from '../shared/types';

declare global {
  interface Window {
    __ouwaveMainInstalled?: boolean;
  }
}

interface PerfWithMemory extends Performance {
  memory?: {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
}

if (!window.__ouwaveMainInstalled) {
  window.__ouwaveMainInstalled = true;
  const isTopFrame = window === window.top;
  let lastEqSettings: EqualizerSettings | null = null;
  let lastRamOpt = true;
  let waveStartingUntil = 0;

  const postToContent = (payload: Record<string, unknown>, mirrorToTop = false): void => {
    const msg = { source: 'ouwave-main', fromIframe: !isTopFrame, ...payload };
    window.postMessage(msg, location.origin);
    if (mirrorToTop && !isTopFrame) {
      try {
        window.top?.postMessage(msg, location.origin);
      } catch {
        // Cross-origin frame
      }
    }
  };

  const forwardToIframes = (payload: Record<string, unknown>): void => {
    if (!isTopFrame) return;
    const frames = document.querySelectorAll<HTMLIFrameElement>(
      'iframe.webiIframeV2Layout, iframe.webiIframe',
    );
    for (const f of frames) {
      try {
        f.contentWindow?.postMessage({ source: 'ouwave-content', ...payload }, location.origin);
      } catch {
        // Ignore cross-origin iframe
      }
    }
  };

  // 1. SourceBuffer memory trimmer (RAM optimization)
  const trimmer = new SourceBufferTrimmer();
  trimmer.install();

  // 2. Passive session capture (client_id, OAuth, currentUser.id, track metadata & native likes)
  const sessionCapture = new SessionCapture(
    (session) => {
      postToContent({ type: 'SESSION_UPDATE', session }, true);
    },
    {
      onTracksSeen: (tracks) => {
        postToContent({ type: 'SC_TRACKS_SEEN', tracks }, true);
      },
      onNativeLike: (trackId, liked) => {
        postToContent({ type: 'NATIVE_LIKE_EVENT', trackId, liked }, true);
      },
    },
  );
  sessionCapture.install();

  // 3. Safe native player EQ bridge (MSE + Web Audio crossfade) + native play-state telemetry
  const eqBridge = new NativeEqBridge(
    (status) => postToContent({ type: 'NATIVE_EQ_STATUS', status }, true),
    () => postToContent({ type: 'NATIVE_PLAYING', programmatic: Date.now() < waveStartingUntil }, true),
    (info) => postToContent({ type: 'NATIVE_PLAY_STATE', info }, true),
  );
  eqBridge.install();

  // Announce iframe readiness so top frame immediately syncs EQ & RAM settings into webiIframe
  if (!isTopFrame) {
    try {
      window.top?.postMessage({ source: 'ouwave-main', type: 'IFRAME_READY' }, location.origin);
    } catch {
      // Ignore
    }
  }

  // 4. SPA navigation notifier (top frame only)
  if (isTopFrame) {
    let lastHref = location.href;
    const emitRouteIfChanged = (): void => {
      if (location.href === lastHref) return;
      lastHref = location.href;
      postToContent({ type: 'ROUTE_CHANGE', href: location.href, pathname: location.pathname });
    };

    const origPushState = history.pushState.bind(history);
    const origReplaceState = history.replaceState.bind(history);

    history.pushState = function patchedPushState(...args): void {
      origPushState(...args);
      emitRouteIfChanged();
    };
    history.replaceState = function patchedReplaceState(...args): void {
      origReplaceState(...args);
      emitRouteIfChanged();
    };
    window.addEventListener('popstate', emitRouteIfChanged);
  }

  // 5. Listen for commands from content script (and from top frame when inside webiIframe)
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin !== location.origin) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data) return;

    // Top frame syncs latest EQ/RAM flags into newly loaded webiIframe
    if (isTopFrame && data.source === 'ouwave-main' && data.type === 'IFRAME_READY') {
      if (lastEqSettings) {
        forwardToIframes({ type: 'SET_EQ_SETTINGS', settings: lastEqSettings });
      }
      forwardToIframes({ type: 'SET_RAM_OPT', enabled: lastRamOpt });
      return;
    }

    if (data.source !== 'ouwave-content') return;

    switch (data.type) {
      case 'PING_SESSION':
        if (isTopFrame) {
          postToContent({ type: 'SESSION_UPDATE', session: sessionCapture.getSession() });
          postToContent({ type: 'NATIVE_EQ_STATUS', status: eqBridge.getStatus() });
        }
        break;
      case 'SET_RAM_OPT':
        lastRamOpt = Boolean(data.enabled);
        trimmer.setEnabled(lastRamOpt);
        forwardToIframes({ type: 'SET_RAM_OPT', enabled: lastRamOpt });
        break;
      case 'PLAY_IN_NATIVE': {
        if (!isTopFrame) break;
        const track = data.track as ScTrack | undefined;
        if (track && track.id && track.permalink_url) {
          waveStartingUntil = Date.now() + 3000;
          void playTrackInNativeSc(track).then((res) => {
            postToContent({
              type: 'PLAY_IN_NATIVE_RESULT',
              trackId: track.id,
              ok: res.ok,
              reason: res.reason,
              diag: res.diag,
            });
          });
        }
        break;
      }
      case 'TOGGLE_NATIVE_PLAY':
        eqBridge.toggleNativePlayPause();
        break;
      case 'SET_NATIVE_VOLUME':
        if (typeof data.volume === 'number') {
          eqBridge.setNativeVolume(data.volume);
          forwardToIframes({ type: 'SET_NATIVE_VOLUME', volume: data.volume });
        }
        break;
      case 'SET_NATIVE_MUTED':
        if (typeof data.muted === 'boolean') {
          eqBridge.setNativeMuted(data.muted);
          forwardToIframes({ type: 'SET_NATIVE_MUTED', muted: data.muted });
        }
        break;
      case 'SET_EQ_SETTINGS':
        if (data.settings) {
          lastEqSettings = data.settings as EqualizerSettings;
          eqBridge.updateSettings(lastEqSettings);
          forwardToIframes({ type: 'SET_EQ_SETTINGS', settings: lastEqSettings });
        }
        break;
      case 'PAUSE_NATIVE':
        eqBridge.pauseNativePlayers();
        forwardToIframes({ type: 'PAUSE_NATIVE' });
        break;
      case 'GET_NATIVE_TIME': {
        const info = eqBridge.getNativePlaybackInfo();
        if (info) {
          postToContent({ type: 'NATIVE_TIME', info }, true);
        } else {
          forwardToIframes({ type: 'GET_NATIVE_TIME' });
        }
        break;
      }
      case 'SEEK_NATIVE':
        if (typeof data.seconds === 'number') {
          eqBridge.seekNativeAudio(data.seconds);
          forwardToIframes({ type: 'SEEK_NATIVE', seconds: data.seconds });
        }
        break;
      case 'TRIM_NOW': {
        const trimmed = trimmer.trimAll(true);
        forwardToIframes({ type: 'TRIM_NOW' });
        if (isTopFrame) {
          postToContent({
            type: 'TRIM_RESULT',
            trimmed,
            trackedBuffers: trimmer.getTrackedCount(),
          });
        }
        break;
      }
      case 'GET_MEMORY': {
        if (!isTopFrame) break;
        const mem = (performance as PerfWithMemory).memory;
        const stats: MemoryStats = mem
          ? {
              available: true,
              usedJSHeapSize: mem.usedJSHeapSize,
              totalJSHeapSize: mem.totalJSHeapSize,
              jsHeapSizeLimit: mem.jsHeapSizeLimit,
              trackedBuffers: trimmer.getTrackedCount(),
            }
          : {
              available: false,
              usedJSHeapSize: 0,
              totalJSHeapSize: 0,
              jsHeapSizeLimit: 0,
              trackedBuffers: trimmer.getTrackedCount(),
            };
        postToContent({ type: 'MEMORY_STATS', stats });
        break;
      }
      default:
        break;
    }
  });
}
