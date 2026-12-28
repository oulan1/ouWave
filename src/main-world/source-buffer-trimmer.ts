export const TRIM_TRIGGER_SECONDS = 90;
export const TRIM_KEEP_BEHIND_SECONDS = 60;
export const TRIM_INTERVAL_MS = 25_000;

/**
 * Pure helper computing safe SourceBuffer remove range.
 * Never trims when currentTime <= 90s; otherwise removes [0, currentTime - 60].
 */
export function computeTrimRange(
  currentTime: number,
  bufferedStart = 0,
): [number, number] | null {
  if (!Number.isFinite(currentTime) || currentTime <= TRIM_TRIGGER_SECONDS) {
    return null;
  }
  const removeEnd = currentTime - TRIM_KEEP_BEHIND_SECONDS;
  if (removeEnd <= 0 || removeEnd <= bufferedStart) {
    return null;
  }
  return [0, removeEnd];
}

interface TrackedBuffer {
  sb: SourceBuffer;
  ms: MediaSource;
}

export class SourceBufferTrimmer {
  private enabled = true;
  private buffers = new Set<TrackedBuffer>();
  private msToBlobUrl = new WeakMap<MediaSource, string>();
  private intervalId: number | null = null;
  private installed = false;

  install(): void {
    if (this.installed) return;
    if (typeof MediaSource === 'undefined') return;
    this.installed = true;

    // Map MediaSource -> blob URL so we can match it to active <audio>/<video> elements
    const origCreateObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (obj: Blob | MediaSource): string => {
      const url = origCreateObjectURL(obj);
      if (obj instanceof MediaSource) {
        this.msToBlobUrl.set(obj, url);
      }
      return url;
    };

    const origAddSourceBuffer = MediaSource.prototype.addSourceBuffer;
    const self = this;

    MediaSource.prototype.addSourceBuffer = function patchedAddSourceBuffer(
      this: MediaSource,
      mimeType: string,
    ): SourceBuffer {
      const sb = origAddSourceBuffer.call(this, mimeType);
      const entry: TrackedBuffer = { sb, ms: this };
      self.buffers.add(entry);

      this.addEventListener(
        'sourceclose',
        () => {
          self.buffers.delete(entry);
        },
        { once: true },
      );
      this.addEventListener(
        'sourceended',
        () => {
          // Keep buffer until closed so trimming still works on paused/seeked playback
        },
        { once: true },
      );

      return sb;
    };

    this.intervalId = window.setInterval(() => {
      if (!this.enabled) return;
      this.trimAll(false);
    }, TRIM_INTERVAL_MS);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  getTrackedCount(): number {
    this.pruneClosed();
    return this.buffers.size;
  }

  private pruneClosed(): void {
    for (const entry of this.buffers) {
      if (entry.ms.readyState === 'closed') {
        this.buffers.delete(entry);
      }
    }
  }

  private findCurrentTimeForMediaSource(ms: MediaSource): number | null {
    const blobUrl = this.msToBlobUrl.get(ms);
    if (blobUrl) {
      const mediaEls = document.querySelectorAll<HTMLMediaElement>('audio, video');
      for (const el of mediaEls) {
        if (el.currentSrc === blobUrl || el.src === blobUrl) {
          return el.currentTime;
        }
      }
    }
    // Fallback: pick non-ouWave playing audio if only one active blob audio exists
    const candidates = Array.from(
      document.querySelectorAll<HTMLAudioElement>('audio:not([data-ouwave-player="true"])'),
    ).filter((a) => a.currentSrc.startsWith('blob:') && !a.paused);
    if (candidates.length === 1) {
      return candidates[0].currentTime;
    }
    return null;
  }

  trimAll(aggressive = false): number {
    this.pruneClosed();
    let trimmedCount = 0;

    for (const entry of this.buffers) {
      const { sb, ms } = entry;
      if (ms.readyState !== 'open') continue;
      if (sb.updating) continue;

      try {
        if (sb.buffered.length === 0) continue;
        const bufferedStart = sb.buffered.start(0);
        const currentTime = this.findCurrentTimeForMediaSource(ms);
        if (currentTime === null) continue;

        const range = aggressive
          ? currentTime > 45
            ? ([0, currentTime - 30] as [number, number])
            : null
          : computeTrimRange(currentTime, bufferedStart);

        if (!range) continue;
        const [start, end] = range;
        if (end <= bufferedStart) continue;

        sb.remove(start, end);
        trimmedCount += 1;
      } catch {
        // Ignore InvalidStateError / race conditions with SoundCloud MSE
      }
    }

    return trimmedCount;
  }

  dispose(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }
}
