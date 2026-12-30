import { describe, expect, it, vi } from 'vitest';
import {
  decidePlaybackRecovery,
  HLS_RECOVER_COOLDOWN_MS,
  MAX_PAUSE_RECOVERY_ATTEMPTS,
  STALL_RECOVER_MS,
  STALL_REFRESH_MS,
} from '../src/content/wave/audio-engine';
import {
  HotHistoryCache,
  isStreamFresh,
  STREAM_TTL_MS,
} from '../src/shared/lru-history';
import type { ResolvedTrackStream, SessionHistoryItem } from '../src/shared/types';

function makeStream(id: number, resolvedAt: number): ResolvedTrackStream {
  return {
    track: {
      id,
      title: `Track ${id}`,
      user_id: id * 10,
      user: { id: id * 10, username: `Artist ${id}` },
      duration: 180_000,
      permalink_url: `https://soundcloud.com/a/t${id}`,
    },
    streamUrl: `https://stream.example.com/${id}.m3u8`,
    protocol: 'hls',
    resolvedAt,
  };
}

function makeHistoryItem(id: number): SessionHistoryItem {
  return {
    trackId: id,
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    artistId: id * 10,
    artworkUrl: '',
    permalinkUrl: `https://soundcloud.com/a/t${id}`,
    artistUrl: '',
    duration: 180_000,
    playedAt: Date.now(),
  };
}

describe('playback watchdog recovery policy', () => {
  const base = {
    userPaused: false,
    ended: false,
    hasStream: true,
    crossfading: false,
    pausedUnexpectedly: false,
    pauseAttempts: 0,
    stallMs: 0,
    hlsRecoverCooldownOk: true,
  };

  it('never intervenes on user pause, ended, empty stream, or active crossfade', () => {
    expect(decidePlaybackRecovery({ ...base, userPaused: true, pausedUnexpectedly: true })).toBe('none');
    expect(decidePlaybackRecovery({ ...base, ended: true, stallMs: 30_000 })).toBe('none');
    expect(decidePlaybackRecovery({ ...base, hasStream: false, pausedUnexpectedly: true })).toBe('none');
    expect(decidePlaybackRecovery({ ...base, crossfading: true, stallMs: 30_000 })).toBe('none');
  });

  it('resumes unexpected pause up to MAX_PAUSE_RECOVERY_ATTEMPTS', () => {
    expect(decidePlaybackRecovery({ ...base, pausedUnexpectedly: true, pauseAttempts: 0 })).toBe('resume');
    expect(
      decidePlaybackRecovery({
        ...base,
        pausedUnexpectedly: true,
        pauseAttempts: MAX_PAUSE_RECOVERY_ATTEMPTS - 1,
      }),
    ).toBe('resume');
    expect(
      decidePlaybackRecovery({
        ...base,
        pausedUnexpectedly: true,
        pauseAttempts: MAX_PAUSE_RECOVERY_ATTEMPTS,
        stallMs: STALL_REFRESH_MS,
      }),
    ).toBe('refresh_stream');
  });

  it('escalates silent stalls from recover_hls to refresh_stream', () => {
    expect(decidePlaybackRecovery({ ...base, stallMs: STALL_RECOVER_MS - 1 })).toBe('none');
    expect(
      decidePlaybackRecovery({ ...base, stallMs: STALL_RECOVER_MS, hlsRecoverCooldownOk: false }),
    ).toBe('none');
    expect(
      decidePlaybackRecovery({ ...base, stallMs: STALL_RECOVER_MS, hlsRecoverCooldownOk: true }),
    ).toBe('recover_hls');
    expect(
      decidePlaybackRecovery({ ...base, stallMs: STALL_REFRESH_MS, hlsRecoverCooldownOk: false }),
    ).toBe('refresh_stream');
    expect(
      decidePlaybackRecovery({ ...base, pausedUnexpectedly: true, nearEnd: true }),
    ).toBe('advance_next');
    expect(
      decidePlaybackRecovery({ ...base, stallMs: STALL_RECOVER_MS, nearEnd: true }),
    ).toBe('advance_next');
    expect(HLS_RECOVER_COOLDOWN_MS).toBeGreaterThan(0);
  });
});

describe('HotHistoryCache signed stream TTL', () => {
  it('evicts expired cached streams and refetches fresh URLs', async () => {
    const now = Date.now();
    expect(isStreamFresh(makeStream(1, now), now)).toBe(true);
    expect(isStreamFresh(makeStream(1, now - STREAM_TTL_MS - 1), now)).toBe(false);
    expect(isStreamFresh(null, now)).toBe(false);

    const loader = vi.fn(async (id: number) => makeStream(id, Date.now()));
    const cache = new HotHistoryCache(loader, 3);

    cache.putPrevious(makeStream(7, now - STREAM_TTL_MS - 5_000));
    expect(cache.getHot(7)).toBeNull();
    expect(cache.getHotSize()).toBe(0);

    cache.putPrevious(makeStream(8, now - STREAM_TTL_MS - 5_000));
    const fresh = await cache.resolveHistoryItem(makeHistoryItem(8));
    expect(loader).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledWith(8);
    expect(isStreamFresh(fresh)).toBe(true);

    cache.setPreloadedNext(makeStream(9, now - STREAM_TTL_MS - 5_000));
    expect(cache.getPreloadedNext()).toBeNull();
    cache.setPreloadedNext(makeStream(10, now - STREAM_TTL_MS - 5_000));
    expect(cache.consumePreloadedNext(10)).toBeNull();
  });
});

describe('NativeEqBridge.pauseNativePlayers self-pause guard', () => {
  it('never clicks .playControl.playing while My Wave owns the bottom bar', async () => {
    const { NativeEqBridge } = await import('../src/main-world/native-eq-bridge');
    const bridge = new NativeEqBridge(() => {}, () => {});

    const root = document.createElement('div');
    root.className = 'playControls';
    root.setAttribute('data-ouwave-wave-bar', 'true');
    const btn = document.createElement('button');
    btn.className = 'playControl playing';
    const onWaveClick = vi.fn();
    btn.addEventListener('click', onWaveClick);
    root.appendChild(btn);
    document.body.appendChild(root);

    bridge.pauseNativePlayers();
    expect(onWaveClick).not.toHaveBeenCalled();

    // When Wave does NOT own the bar, native SC playing button IS clicked
    root.removeAttribute('data-ouwave-wave-bar');
    bridge.pauseNativePlayers();
    expect(onWaveClick).toHaveBeenCalledTimes(1);

    root.remove();
  });
});
