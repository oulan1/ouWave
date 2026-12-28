export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export const COOLDOWN_FINISHED_MS = 48 * HOUR_MS;
export const COOLDOWN_EARLY_SKIP_MS = 30 * DAY_MS;
export const AUTO_MUTE_DISLIKE_THRESHOLD = 3;
export const SEEK_BACK_REWARD_THRESHOLD_SEC = 30;

export interface ScoreDelta {
  artistDelta: number;
  genreTagDelta: number;
  cooldownMs: number;
  banTrack?: boolean;
  incrementDislike?: boolean;
  outcome?: 'finished' | 'skip_early' | 'skip_mid' | 'skip_late' | 'dislike' | 'like';
}

export function scoreColdStart(): ScoreDelta {
  // Balanced cold-start weights: enough to avoid random noise while letting live votes lead
  return { artistDelta: 0.7, genreTagDelta: 0.55, cooldownMs: 0 };
}

export function scoreLike(): ScoreDelta {
  return {
    artistDelta: 5,
    genreTagDelta: 3,
    cooldownMs: 0,
    outcome: 'like',
  };
}

export function scoreUnlike(): ScoreDelta {
  return {
    artistDelta: -5,
    genreTagDelta: -3,
    cooldownMs: 0,
  };
}

/**
 * Rewind >= 30s or full replay rewards +3/+2 at most ONCE per playback.
 * Rewind < 30s strictly gives 0/0.
 */
export function scoreSeekBack(deltaSeconds: number, alreadyRewardedThisPlay: boolean): ScoreDelta {
  if (alreadyRewardedThisPlay || deltaSeconds < SEEK_BACK_REWARD_THRESHOLD_SEC) {
    return { artistDelta: 0, genreTagDelta: 0, cooldownMs: 0 };
  }
  return { artistDelta: 3, genreTagDelta: 2, cooldownMs: 0 };
}

export function scoreReplay(alreadyRewardedThisPlay: boolean): ScoreDelta {
  if (alreadyRewardedThisPlay) {
    return { artistDelta: 0, genreTagDelta: 0, cooldownMs: 0 };
  }
  return { artistDelta: 3, genreTagDelta: 2, cooldownMs: 0 };
}

/**
 * Playback completion / skip scoring table:
 * - >= 80%: artist +2, genre/tags +1, cooldown 48h
 * - < 80% (any skip or fast-forward): artist 0, genre/tags 0, no penalty/cooldown
 *   so casually flipping tracks never harms genres or artists.
 */
export function scorePlaybackEnd(listenedSeconds: number, durationSeconds: number): ScoreDelta {
  const safeDuration = Math.max(durationSeconds, 1);
  const ratio = Math.min(1, Math.max(0, listenedSeconds / safeDuration));

  if (ratio >= 0.8) {
    return {
      artistDelta: 2,
      genreTagDelta: 1,
      cooldownMs: COOLDOWN_FINISHED_MS,
      outcome: 'finished',
    };
  }
  if (ratio >= 0.5) {
    return {
      artistDelta: 0,
      genreTagDelta: 0,
      cooldownMs: 0,
      outcome: 'skip_late',
    };
  }
  if (listenedSeconds >= 15) {
    return {
      artistDelta: 0,
      genreTagDelta: 0,
      cooldownMs: 0,
      outcome: 'skip_mid',
    };
  }
  return {
    artistDelta: 0,
    genreTagDelta: 0,
    cooldownMs: 0,
    outcome: 'skip_early',
  };
}

export function scoreDislike(): ScoreDelta {
  return {
    artistDelta: -4,
    genreTagDelta: -1.5,
    cooldownMs: 0,
    banTrack: true,
    incrementDislike: true,
    outcome: 'dislike',
  };
}

export function shouldMuteArtist(dislikeCount: number): boolean {
  return dislikeCount >= AUTO_MUTE_DISLIKE_THRESHOLD;
}
