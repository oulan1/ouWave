import { SourceBufferTrimmer } from './source-buffer-trimmer';
import { SessionCapture } from './session-capture';
import { NativeEqBridge } from './native-eq-bridge';
import type { EqualizerSettings, MemoryStats } from '../shared/types';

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

  const postToContent = (payload: Record<string, unknown>): void => {
    window.postMessage({ source: 'ouwave-main', ...payload }, location.origin);
  };

  // 1. SourceBuffer memory trimmer (RAM optimization)
  const trimmer = new SourceBufferTrimmer();
  trimmer.install();

  // 2. Passive session capture (client_id, OAuth, currentUser.id, track metadata & native likes)
  const sessionCapture = new SessionCapture(
    (session) => {
      postToContent({ type: 'SESSION_UPDATE', session });
    },
    {
      onTracksSeen: (tracks) => {
        postToContent({ type: 'SC_TRACKS_SEEN', tracks });
      },
      onNativeLike: (trackId, liked) => {
        postToContent({ type: 'NATIVE_LIKE_EVENT', trackId, liked });
      },
    },
  );
  sessionCapture.install();

  // 3. Safe native player EQ bridge + mutual pause + passive play-state tracking
  const eqBridge = new NativeEqBridge(
    (status) => postToContent({ type: 'NATIVE_EQ_STATUS', status }),
    () => postToContent({ type: 'NATIVE_PLAYING' }),
    (info) => postToContent({ type: 'NATIVE_PLAY_STATE', info }),
  );
  eqBridge.install();

  // 4. SPA navigation notifier (history.pushState / replaceState / popstate)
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

  // 5. Listen for commands from content script
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || data.source !== 'ouwave-content') return;

    switch (data.type) {
      case 'PING_SESSION':
        postToContent({ type: 'SESSION_UPDATE', session: sessionCapture.getSession() });
        postToContent({ type: 'NATIVE_EQ_STATUS', status: eqBridge.getStatus() });
        break;
      case 'SET_RAM_OPT':
        trimmer.setEnabled(Boolean(data.enabled));
        break;
      case 'SET_EQ_SETTINGS':
        if (data.settings) {
          eqBridge.updateSettings(data.settings as EqualizerSettings);
        }
        break;
      case 'PAUSE_NATIVE':
        eqBridge.pauseNativePlayers();
        break;
      case 'GET_NATIVE_TIME':
        postToContent({ type: 'NATIVE_TIME', info: eqBridge.getNativePlaybackInfo() });
        break;
      case 'SEEK_NATIVE':
        if (typeof data.seconds === 'number') {
          eqBridge.seekNativeAudio(data.seconds);
        }
        break;
      case 'TRIM_NOW': {
        const trimmed = trimmer.trimAll(true);
        postToContent({
          type: 'TRIM_RESULT',
          trimmed,
          trackedBuffers: trimmer.getTrackedCount(),
        });
        break;
      }
      case 'GET_MEMORY': {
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
