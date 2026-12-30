export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export const COOLDOWN_ENGAGED_MS = 7 * DAY_MS;
export const COOLDOWN_FINISHED_MS = 14 * DAY_MS;
export const COOLDOWN_SKIP_MS = 7 * DAY_MS;
export const COOLDOWN_EARLY_SKIP_MS = 30 * DAY_MS;
export const AUTO_MUTE_DISLIKE_THRESHOLD = 3;
export const SEEK_BACK_REWARD_THRESHOLD_SEC = 30;

export interface ScoreDelta {
  artistDelta: number;
  genreTagDelta: number;
  cooldownMs: number;
  banTrack?: boolean;
  incrementDislike?: boolean;
  outcome?: 'finished' | 'engaged' | 'skip_early' | 'skip_mid' | 'skip_late' | 'dislike' | 'like';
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

export function scoreAddToPlaylist(): ScoreDelta {
  // Adding a track to a playlist is a strong explicit curation signal (Yandex/VK Music)
  return {
    artistDelta: 4,
    genreTagDelta: 2.5,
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
 * Playback completion / skip scoring table (modeled on Yandex Music Listen+ & VK Music):
 * - >= 80% (full listen): artist +2.5, genre/tags +1.5, track cooldown 14d
 * - 50% – 79% (engaged listen, Yandex Listen+ threshold): artist +0.75, genre/tags +0.5, track cooldown 7d
 * - < 50% (short listen / skip): artist 0, genre/tags 0, track-only cooldown 7d
 *   (skips never subtract permanent taste weights — they only steer the current session and prevent repeats)
 */
export function scorePlaybackEnd(listenedSeconds: number, durationSeconds: number): ScoreDelta {
  const safeDuration = Math.max(durationSeconds, 1);
  const ratio = Math.min(1, Math.max(0, listenedSeconds / safeDuration));

  if (ratio >= 0.8) {
    return {
      artistDelta: 2.5,
      genreTagDelta: 1.5,
      cooldownMs: COOLDOWN_FINISHED_MS,
      outcome: 'finished',
    };
  }
  if (ratio >= 0.5) {
    return {
      artistDelta: 0.75,
      genreTagDelta: 0.5,
      cooldownMs: COOLDOWN_ENGAGED_MS,
      outcome: 'engaged',
    };
  }
  if (listenedSeconds >= 15) {
    return {
      artistDelta: 0,
      genreTagDelta: 0,
      cooldownMs: COOLDOWN_SKIP_MS,
      outcome: 'skip_mid',
    };
  }
  return {
    artistDelta: 0,
    genreTagDelta: 0,
    cooldownMs: COOLDOWN_SKIP_MS,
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
