import type { BadgeIconKind, RemoteBadgeEntry } from './types';

export const REMOTE_BADGES_URL =
  'https://raw.githubusercontent.com/oulan1/ouWave/main/badges.json';
const CACHE_KEY = 'ouwave_remote_badges_cache';
export const REMOTE_BADGES_TTL_MS = 60 * 60 * 1000; // 1 hour

const ALLOWED_ICONS = new Set<BadgeIconKind>(['hammer', 'cloud', 'star', 'heart', 'crown', 'bolt']);
const SAFE_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/;
const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;

export const DEFAULT_BADGE_REGISTRY: Record<string, RemoteBadgeEntry> = {
  neketke: {
    icon: 'hammer',
    badgeColor: ['#6EE7B7', '#10B981', '#047857'],
    nameColor: '#4ade80',
    nameHoverColor: '#86efac',
    tooltip: 'Разработчик ouWave',
    tooltipBg: '#062117',
    tooltipBorder: 'rgba(16, 185, 129, 0.8)',
    tooltipText: '#d1fae5',
  },
  'animej-top': {
    icon: 'cloud',
    badgeColor: ['#A855F7', '#8B5CF6', '#6D28D9'],
    nameColor: '#c084fc',
    nameHoverColor: '#d8b4fe',
    tooltip: 'Этот пользователь поддержал создание ouWave',
    tooltipBg: '#171222',
    tooltipBorder: 'rgba(168, 85, 247, 0.7)',
    tooltipText: '#f3e8ff',
  },
};

function safeColor(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && SAFE_COLOR_RE.test(raw.trim())) {
    return raw.trim();
  }
  return fallback;
}

export function sanitizeBadgeRegistry(raw: unknown): Record<string, RemoteBadgeEntry> {
  const out: Record<string, RemoteBadgeEntry> = { ...DEFAULT_BADGE_REGISTRY };
  if (!raw || typeof raw !== 'object') return out;
  const root = raw as { badges?: Record<string, Partial<RemoteBadgeEntry>> };
  const map = root.badges && typeof root.badges === 'object' ? root.badges : (raw as Record<string, Partial<RemoteBadgeEntry>>);

  for (const [rawSlug, entry] of Object.entries(map)) {
    const slug = rawSlug.trim().toLowerCase();
    if (!SAFE_SLUG_RE.test(slug) || !entry || typeof entry !== 'object') continue;
    const icon = ALLOWED_ICONS.has(entry.icon as BadgeIconKind) ? (entry.icon as BadgeIconKind) : 'cloud';
    const colors = Array.isArray(entry.badgeColor) && entry.badgeColor.length >= 3
      ? ([
          safeColor(entry.badgeColor[0], '#A855F7'),
          safeColor(entry.badgeColor[1], '#8B5CF6'),
          safeColor(entry.badgeColor[2], '#6D28D9'),
        ] as [string, string, string])
      : DEFAULT_BADGE_REGISTRY['animej-top'].badgeColor;
    const tooltip =
      typeof entry.tooltip === 'string' && entry.tooltip.trim()
        ? entry.tooltip.trim().slice(0, 120)
        : 'Этот пользователь поддержал создание ouWave';

    out[slug] = {
      icon,
      badgeColor: colors,
      nameColor: safeColor(entry.nameColor, colors[0]),
      nameHoverColor: safeColor(entry.nameHoverColor, colors[0]),
      tooltip,
      tooltipBg: safeColor(entry.tooltipBg, '#171222'),
      tooltipBorder: safeColor(entry.tooltipBorder, colors[1]),
      tooltipText: safeColor(entry.tooltipText, '#f8fafc'),
    };
  }
  return out;
}

export function renderBadgeSvg(entry: RemoteBadgeEntry, gradId: string): string {
  const [c1, c2, c3] = entry.badgeColor;
  const defs = `<defs><linearGradient id="${gradId}" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${c1}"/><stop offset="52%" stop-color="${c2}"/><stop offset="100%" stop-color="${c3}"/></linearGradient></defs>`;

  if (entry.icon === 'cloud') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="5 33 119 57" preserveAspectRatio="xMidYMid meet" fill="none" aria-hidden="true"><defs><linearGradient id="${gradId}" x1="6" y1="34" x2="123" y2="89" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${c1}"/><stop offset="55%" stop-color="${c2}"/><stop offset="100%" stop-color="${c3}"/></linearGradient></defs><g fill="url(#${gradId})"><rect x="6" y="70" width="5.5" height="19" rx="2.75"/><rect x="16" y="57" width="6" height="32" rx="3"/><rect x="26.5" y="61" width="6" height="28" rx="3"/><rect x="37" y="45" width="6" height="44" rx="3"/><rect x="47.5" y="42" width="6" height="47" rx="3"/><path d="M60.5 39.2C63.8 36.2 69.2 34 75.5 34C88.2 34 98.7 43.3 100.7 55.5C102.5 54.9 104.5 54.6 106.5 54.6C115.6 54.6 123 62.1 123 71.8C123 81.3 115.5 89 106 89H62C59.8 89 58 87.2 58 85V43.8C58 42.1 58.9 40.5 60.5 39.2Z"/></g></svg>`;
  }

  if (entry.icon === 'hammer') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet" fill="none" aria-hidden="true">${defs}<g transform="translate(10.7 11.9) scale(0.88) rotate(45) translate(-11.5 -12.3)" fill="url(#${gradId})"><path d="M 2.3 7.6 C 4.2 3.2, 8.8 2.1, 14.3 3.4 C 15.6 3.7, 16.3 2.9, 17.1 2.2 L 19.6 2.2 C 20.4 2.2, 20.9 2.8, 20.9 3.6 L 20.9 7.8 C 20.9 8.6, 20.4 9.2, 19.6 9.2 L 17.1 9.2 C 16.3 9.2, 15.8 8.3, 14.9 8.3 C 14.2 8.3, 13.8 8.7, 13.8 9.6 L 9.4 9.6 C 9.4 7.3, 8.1 6.0, 5.7 6.4 C 4.3 6.6, 3.2 7.1, 2.3 7.6 Z"/><path d="M 9.4 10.9 H 13.8 V 21.1 A 1.5 1.5 0 0 1 12.3 22.6 H 10.9 A 1.5 1.5 0 0 1 9.4 21.1 Z"/></g></svg>`;
  }

  if (entry.icon === 'star') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">${defs}<path d="M12 2.4l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.2l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.4z" fill="url(#${gradId})"/></svg>`;
  }

  if (entry.icon === 'heart') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">${defs}<path d="M12 20.8l-1.4-1.3C5.4 14.8 2 11.7 2 8a5.2 5.2 0 0 1 5.3-5.2c1.8 0 3.5.9 4.7 2.2 1.2-1.3 2.9-2.2 4.7-2.2A5.2 5.2 0 0 1 22 8c0 3.7-3.4 6.8-8.6 11.5L12 20.8z" fill="url(#${gradId})"/></svg>`;
  }

  if (entry.icon === 'crown') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">${defs}<path d="M3 18L2 7l5.5 4.2L12 4l4.5 7.2L22 7l-1 11H3zm0 2h18v2H3v-2z" fill="url(#${gradId})"/></svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">${defs}<path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" fill="url(#${gradId})"/></svg>`;
}

/**
 * Fetches badges.json from GitHub raw (MV3 background worker) with 1h storage cache & safe defaults fallback.
 */
export async function fetchRemoteBadgesDirect(
  force = false,
): Promise<Record<string, RemoteBadgeEntry>> {
  const now = Date.now();
  try {
    const rawCache = await chrome.storage.local.get(CACHE_KEY);
    const cached = rawCache[CACHE_KEY] as
      | { fetchedAt?: number; badges?: Record<string, RemoteBadgeEntry> }
      | undefined;
    if (
      !force &&
      cached?.badges &&
      typeof cached.fetchedAt === 'number' &&
      now - cached.fetchedAt < REMOTE_BADGES_TTL_MS
    ) {
      return sanitizeBadgeRegistry({ badges: cached.badges });
    }
  } catch {
    // Ignore storage read failure
  }

  try {
    const res = await fetch(REMOTE_BADGES_URL, { cache: 'no-store' });
    if (!res.ok) return DEFAULT_BADGE_REGISTRY;
    const json = await res.json();
    const badges = sanitizeBadgeRegistry(json);
    try {
      await chrome.storage.local.set({ [CACHE_KEY]: { fetchedAt: now, badges } });
    } catch {
      // Ignore storage write failure
    }
    return badges;
  } catch {
    return DEFAULT_BADGE_REGISTRY;
  }
}
