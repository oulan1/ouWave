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

export function normalizeGenre(raw?: string, tagList?: string): string {
  const candidates: string[] = [];
  if (raw && raw.trim()) candidates.push(raw.trim());
  if (tagList && tagList.trim()) candidates.push(tagList.trim());

  for (const source of candidates) {
    const trimmed = source.toLowerCase();
    if (!trimmed || trimmed === 'other' || trimmed === 'music' || trimmed === 'all-music') {
      continue;
    }

    const exact = SC_GENRES.find((g) => g.toLowerCase() === trimmed);
    if (exact) return exact;

    if (
      /\b(hip[- ]?hop|rap|phonk|drill|plugg|boom\s?bap|grime|cloud\s?rap|hyperpop|glitchcore)\b/.test(
        trimmed,
      )
    ) {
      return 'Hip-hop & Rap';
    }
    if (/\b(dnb|drum\s*(&|and)?\s*bass|jungle|liquid)\b/.test(trimmed)) return 'Drum & Bass';
    if (/\b(r&b|rnb|soul|neo[- ]?soul)\b/.test(trimmed)) return 'R&B & Soul';
    if (/\b(edm|big\s?room|future\s?bass|hardstyle|electro\s?house|dance)\b/.test(trimmed)) {
      return 'Dance & EDM';
    }
    if (/\b(deep\s?house|melodic\s?house|afro\s?house)\b/.test(trimmed)) return 'Deep House';
    if (/\b(tech\s?house|house|ukg|garage)\b/.test(trimmed)) return 'House';
    if (/\b(techno|hard\s?techno|minimal|rave)\b/.test(trimmed)) return 'Techno';
    if (/\b(trance|psytrance)\b/.test(trimmed)) return 'Trance';
    if (/\b(dubstep|riddim|bass\s?music)\b/.test(trimmed)) return 'Dubstep';
    if (/\b(trap|wave|witch\s?house|phonkwave)\b/.test(trimmed)) return 'Trap';
    if (/\b(trip[- ]?hop|downtempo)\b/.test(trimmed)) return 'Triphop';
    if (/\b(ambient|lo[- ]?fi|chillout|chillwave|drone|sleep)\b/.test(trimmed)) return 'Ambient';
    if (/\b(synthwave|retrowave|electronic|electronica|idm|breakbeat|electro)\b/.test(trimmed)) {
      return 'Electronic';
    }
    if (/\b(alt[- ]?rock|alternative|post[- ]?punk|shoegaze|grunge|emo)\b/.test(trimmed)) {
      return 'Alternative Rock';
    }
    if (/\b(metal|deathcore|metalcore|heavy|black\s?metal|thrash)\b/.test(trimmed)) return 'Metal';
    if (/\b(rock|punk|garage\s?rock|hard\s?rock)\b/.test(trimmed)) return 'Rock';
    if (/\b(indie|bedroom\s?pop|dream\s?pop)\b/.test(trimmed)) return 'Indie';
    if (/\b(folk|singer[- ]?songwriter|acoustic)\b/.test(trimmed)) {
      return 'Folk & Singer-Songwriter';
    }
    if (/\b(jazz|blues|bossa)\b/.test(trimmed)) return 'Jazz & Blues';
    if (/\b(classical|orchestral|symphony|opera|baroque)\b/.test(trimmed)) return 'Classical';
    if (/\b(piano|neoclassical)\b/.test(trimmed)) return 'Piano';
    if (/\b(soundtrack|ost|score|cinematic)\b/.test(trimmed)) return 'Soundtrack';
    if (/\b(disco|nu[- ]?disco|funk)\b/.test(trimmed)) return 'Disco';
    if (/\b(reggaeton|dembow)\b/.test(trimmed)) return 'Reggaeton';
    if (/\b(dancehall)\b/.test(trimmed)) return 'Dancehall';
    if (/\b(reggae|dub)\b/.test(trimmed)) return 'Reggae';
    if (/\b(latin|salsa|bachata)\b/.test(trimmed)) return 'Latin';
    if (/\b(country|americana)\b/.test(trimmed)) return 'Country';
    if (/\b(world|afrobeat|ethnic)\b/.test(trimmed)) return 'World';
    if (/\b(pop|k[- ]?pop|j[- ]?pop|synth[- ]?pop)\b/.test(trimmed)) return 'Pop';
  }

  return '';
}

export function isDisplayableGenre(genre: string): boolean {
  const g = genre.trim().toLowerCase();
  return Boolean(g && g !== 'other' && g !== 'unknown' && g !== 'none' && g !== 'all-music');
}
