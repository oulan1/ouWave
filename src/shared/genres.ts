import type { ActivityMode, MoodMode, LanguageFilter } from './types';

export const SC_GENRES = [
  'Alternative Rock',
  'Ambient',
  'Classical',
  'Country',
  'Dance & EDM',
  'Dancehall',
  'Deep House',
  'Disco',
  'Drum & Bass',
  'Dubstep',
  'Electronic',
  'Folk & Singer-Songwriter',
  'Hip-hop & Rap',
  'House',
  'Indie',
  'Jazz & Blues',
  'Latin',
  'Metal',
  'Piano',
  'Pop',
  'R&B & Soul',
  'Reggae',
  'Reggaeton',
  'Rock',
  'Soundtrack',
  'Techno',
  'Trance',
  'Trap',
  'Triphop',
  'World',
] as const;

export type ScGenre = (typeof SC_GENRES)[number];

export const GENRE_SLUGS: Record<ScGenre, string> = {
  'Alternative Rock': 'alternativerock',
  Ambient: 'ambient',
  Classical: 'classical',
  Country: 'country',
  'Dance & EDM': 'danceedm',
  Dancehall: 'dancehall',
  'Deep House': 'deephouse',
  Disco: 'disco',
  'Drum & Bass': 'drumbass',
  Dubstep: 'dubstep',
  Electronic: 'electronic',
  'Folk & Singer-Songwriter': 'folksingersongwriter',
  'Hip-hop & Rap': 'hiphoprap',
  House: 'house',
  Indie: 'indie',
  'Jazz & Blues': 'jazzblues',
  Latin: 'latin',
  Metal: 'metal',
  Piano: 'piano',
  Pop: 'pop',
  'R&B & Soul': 'rbsoul',
  Reggae: 'reggae',
  Reggaeton: 'reggaeton',
  Rock: 'rock',
  Soundtrack: 'soundtrack',
  Techno: 'techno',
  Trance: 'trance',
  Trap: 'trap',
  Triphop: 'triphop',
  World: 'world',
};

export const ADJACENT_GENRES: Record<string, string[]> = {
  'Alternative Rock': ['Indie', 'Rock', 'Metal'],
  Ambient: ['Electronic', 'Piano', 'Soundtrack', 'Triphop'],
  Classical: ['Piano', 'Soundtrack', 'Ambient'],
  Country: ['Folk & Singer-Songwriter', 'Rock', 'Pop'],
  'Dance & EDM': ['House', 'Techno', 'Trance', 'Electronic'],
  Dancehall: ['Reggae', 'Reggaeton', 'Latin'],
  'Deep House': ['House', 'Techno', 'Electronic'],
  Disco: ['House', 'Pop', 'R&B & Soul'],
  'Drum & Bass': ['Dubstep', 'Electronic', 'Techno'],
  Dubstep: ['Trap', 'Drum & Bass', 'Electronic'],
  Electronic: ['House', 'Techno', 'Ambient', 'Deep House'],
  'Folk & Singer-Songwriter': ['Indie', 'Country', 'Jazz & Blues'],
  'Hip-hop & Rap': ['Trap', 'R&B & Soul', 'Triphop'],
  House: ['Deep House', 'Techno', 'Dance & EDM', 'Disco'],
  Indie: ['Alternative Rock', 'Folk & Singer-Songwriter', 'Pop'],
  'Jazz & Blues': ['R&B & Soul', 'Triphop', 'Piano'],
  Latin: ['Reggaeton', 'Pop', 'Dancehall'],
  Metal: ['Rock', 'Alternative Rock', 'Dubstep'],
  Piano: ['Classical', 'Ambient', 'Soundtrack'],
  Pop: ['Indie', 'R&B & Soul', 'Dance & EDM'],
  'R&B & Soul': ['Hip-hop & Rap', 'Pop', 'Jazz & Blues'],
  Reggae: ['Dancehall', 'Triphop', 'World'],
  Reggaeton: ['Latin', 'Dancehall', 'Trap'],
  Rock: ['Alternative Rock', 'Indie', 'Metal'],
  Soundtrack: ['Ambient', 'Classical', 'Piano'],
  Techno: ['House', 'Deep House', 'Trance', 'Electronic'],
  Trance: ['Techno', 'Dance & EDM', 'Electronic'],
  Trap: ['Hip-hop & Rap', 'Dubstep', 'Electronic'],
  Triphop: ['Ambient', 'Electronic', 'Hip-hop & Rap'],
  World: ['Reggae', 'Folk & Singer-Songwriter', 'Latin'],
};

export const MOOD_OPTIONS: { id: MoodMode; label: string }[] = [
  { id: 'default', label: 'По умолчанию' },
  { id: 'favorite', label: 'Любимое' },
  { id: 'unfamiliar', label: 'Незнакомое' },
  { id: 'popular', label: 'Популярное' },
  { id: 'niche', label: 'Нишевое' },
];

export const ACTIVITY_OPTIONS: { id: ActivityMode; label: string }[] = [
  { id: 'none', label: 'Любое' },
  { id: 'study', label: 'Учусь' },
  { id: 'workout', label: 'Тренируюсь' },
  { id: 'commute', label: 'В дороге' },
  { id: 'chill', label: 'Отдыхаю' },
  { id: 'night', label: 'Ночью' },
  { id: 'party', label: 'Вечеринка' },
];

export const LANGUAGE_OPTIONS: { id: LanguageFilter; label: string }[] = [
  { id: 'any', label: 'Любой' },
  { id: 'ru', label: 'Русский' },
  { id: 'foreign', label: 'Иностранный' },
  { id: 'instrumental', label: 'Без слов' },
];

export const ACTIVITY_PROFILE: Record<
  ActivityMode,
  { genres: string[]; tags: string[] }
> = {
  none: { genres: [], tags: [] },
  study: {
    genres: ['Ambient', 'Piano', 'Classical', 'Soundtrack', 'Triphop', 'Jazz & Blues'],
    tags: ['lofi', 'lo-fi', 'study', 'focus', 'instrumental', 'chill', 'calm'],
  },
  workout: {
    genres: ['Drum & Bass', 'Dubstep', 'Trap', 'Techno', 'Dance & EDM', 'Metal', 'Hip-hop & Rap'],
    tags: ['phonk', 'hard', 'gym', 'workout', 'bass', 'energy', 'rave', 'fitness'],
  },
  commute: {
    genres: ['Pop', 'Hip-hop & Rap', 'Indie', 'Electronic', 'House', 'Deep House'],
    tags: ['drive', 'road', 'vibe', 'nightdrive', 'car', 'bass'],
  },
  chill: {
    genres: ['Ambient', 'Deep House', 'R&B & Soul', 'Indie', 'Jazz & Blues', 'Triphop', 'Reggae'],
    tags: ['chill', 'relax', 'sunset', 'lofi', 'soft', 'downtempo'],
  },
  night: {
    genres: ['Deep House', 'Ambient', 'Triphop', 'R&B & Soul', 'Techno', 'Electronic'],
    tags: ['night', 'late', 'dark', 'moody', 'phonk', 'wave', 'witchhouse', 'afterhours'],
  },
  party: {
    genres: ['Dance & EDM', 'House', 'Disco', 'Reggaeton', 'Trap', 'Pop', 'Techno'],
    tags: ['party', 'club', 'dance', 'remix', 'banger', 'dj', 'festival'],
  },
};

export function normalizeGenre(raw?: string): string {
  if (!raw) return 'Other';
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return 'Other';
  const exact = SC_GENRES.find((g) => g.toLowerCase() === trimmed);
  if (exact) return exact;
  if (trimmed.includes('hip') || trimmed.includes('rap') || trimmed === 'phonk') {
    return 'Hip-hop & Rap';
  }
  if (trimmed.includes('dnb') || trimmed.includes('drum')) return 'Drum & Bass';
  if (trimmed.includes('r&b') || trimmed.includes('rnb') || trimmed.includes('soul')) {
    return 'R&B & Soul';
  }
  if (trimmed.includes('edm') || trimmed.includes('dance')) return 'Dance & EDM';
  if (trimmed.includes('deep house')) return 'Deep House';
  if (trimmed.includes('house')) return 'House';
  if (trimmed.includes('techno')) return 'Techno';
  if (trimmed.includes('trap')) return 'Trap';
  if (trimmed.includes('dubstep')) return 'Dubstep';
  if (trimmed.includes('ambient') || trimmed.includes('lofi') || trimmed.includes('lo-fi')) {
    return 'Ambient';
  }
  if (trimmed.includes('alt')) return 'Alternative Rock';
  if (trimmed.includes('rock')) return 'Rock';
  if (trimmed.includes('indie')) return 'Indie';
  if (trimmed.includes('electro')) return 'Electronic';
  if (trimmed.includes('pop')) return 'Pop';
  return raw.trim();
}
