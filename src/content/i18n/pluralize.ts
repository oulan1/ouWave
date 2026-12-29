export function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.floor(n));
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 19) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

const COUNTER_FORMS: Record<string, [string, string, string]> = {
  play: ['прослушивание', 'прослушивания', 'прослушиваний'],
  plays: ['прослушивание', 'прослушивания', 'прослушиваний'],
  like: ['лайк', 'лайка', 'лайков'],
  likes: ['лайк', 'лайка', 'лайков'],
  repost: ['репост', 'репоста', 'репостов'],
  reposts: ['репост', 'репоста', 'репостов'],
  comment: ['комментарий', 'комментария', 'комментариев'],
  comments: ['комментарий', 'комментария', 'комментариев'],
  follower: ['подписчик', 'подписчика', 'подписчиков'],
  followers: ['подписчик', 'подписчика', 'подписчиков'],
  track: ['трек', 'трека', 'треков'],
  tracks: ['трек', 'трека', 'треков'],
  playlist: ['плейлист', 'плейлиста', 'плейлистов'],
  playlists: ['плейлист', 'плейлиста', 'плейлистов'],
  album: ['альбом', 'альбома', 'альбомов'],
  albums: ['альбом', 'альбома', 'альбомов'],
  station: ['станция', 'станции', 'станций'],
  stations: ['станция', 'станции', 'станций'],
};

const TIME_UNITS: Record<string, [string, string, string]> = {
  second: ['секунду', 'секунды', 'секунд'],
  seconds: ['секунду', 'секунды', 'секунд'],
  minute: ['минуту', 'минуты', 'минут'],
  minutes: ['минуту', 'минуты', 'минут'],
  hour: ['час', 'часа', 'часов'],
  hours: ['час', 'часа', 'часов'],
  day: ['день', 'дня', 'дней'],
  days: ['день', 'дня', 'дней'],
  week: ['неделю', 'недели', 'недель'],
  weeks: ['неделю', 'недели', 'недель'],
  month: ['месяц', 'месяца', 'месяцев'],
  months: ['месяц', 'месяца', 'месяцев'],
  year: ['год', 'года', 'лет'],
  years: ['год', 'года', 'лет'],
};

const RELATIVE_TIME_RE =
  /^(\d+|a|an)\s+(seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+ago$/i;

const COUNTER_RE =
  /^([\d,.\s]+)\s+(plays?|likes?|reposts?|comments?|followers?|tracks?|playlists?|albums?|stations?)$/i;

const COMPACT_COUNTER_RE =
  /^([\d,.]+)([KMB])\s+(plays?|likes?|reposts?|comments?|followers?|tracks?|playlists?|albums?|stations?)$/i;

const FOLLOWING_RE = /^([\d,.\s]+[KMB]?)\s+following$/i;

const SUFFIX_MAP: Record<string, string> = {
  K: 'тыс.',
  M: 'млн',
  B: 'млрд',
};

export function translateDynamicString(input: string): string | null {
  const rawTrimmed = input.trim();
  if (!rawTrimmed) return null;

  // Handle separator prefixes like "· 6 years ago" or "• 2 months ago"
  const bulletMatch = rawTrimmed.match(/^([·•\-–]\s*)(.+)$/);
  if (bulletMatch) {
    const inner = translateDynamicString(bulletMatch[2]);
    if (inner) return `${bulletMatch[1]}${inner}`;
  }

  const trimmed = rawTrimmed;

  if (/^just\s+now$/i.test(trimmed)) return 'только что';
  if (/^a\s+few\s+seconds\s+ago$/i.test(trimmed)) return 'несколько секунд назад';
  if (/^yesterday$/i.test(trimmed)) return 'вчера';

  // Relative time: "1 month ago" -> "1 месяц назад", "2 months ago" -> "2 месяца назад"
  const timeMatch = trimmed.match(RELATIVE_TIME_RE);
  if (timeMatch) {
    const rawNum = timeMatch[1].toLowerCase();
    const num = rawNum === 'a' || rawNum === 'an' ? 1 : Number.parseInt(rawNum, 10);
    const unitKey = timeMatch[2].toLowerCase();
    const forms = TIME_UNITS[unitKey];
    if (forms && Number.isFinite(num)) {
      const label = num === 1 && (rawNum === 'a' || rawNum === 'an') ? forms[0] : `${num} ${pluralRu(num, ...forms)}`;
      return `${label} назад`;
    }
  }

  // "50 following" -> "50 подписок"
  const followingMatch = trimmed.match(FOLLOWING_RE);
  if (followingMatch) {
    return `${followingMatch[1].trim()} подписок`;
  }

  // Compact counters: "1.2K plays" -> "1.2 тыс. прослушиваний"
  const compactMatch = trimmed.match(COMPACT_COUNTER_RE);
  if (compactMatch) {
    const numPart = compactMatch[1];
    const suffix = compactMatch[2].toUpperCase();
    const unitKey = compactMatch[3].toLowerCase();
    const forms = COUNTER_FORMS[unitKey];
    if (forms) {
      return `${numPart} ${SUFFIX_MAP[suffix] ?? suffix} ${forms[2]}`;
    }
  }

  // Exact counters: "1 play" / "2 plays" / "5 plays"
  const counterMatch = trimmed.match(COUNTER_RE);
  if (counterMatch) {
    const rawDigits = counterMatch[1].replace(/[,\s]/g, '');
    const num = Number.parseFloat(rawDigits);
    const unitKey = counterMatch[2].toLowerCase();
    const forms = COUNTER_FORMS[unitKey];
    if (forms && Number.isFinite(num)) {
      return `${counterMatch[1].trim()} ${pluralRu(num, ...forms)}`;
    }
  }

  // Dynamic sorting / view all counters
  const viewAllMatch = trimmed.match(/^View all\s+([\d,.\s]+)\s+(likes|reposts|comments|tracks)$/i);
  if (viewAllMatch) {
    const key = viewAllMatch[2].toLowerCase();
    const labelMap: Record<string, string> = {
      likes: 'лайки',
      reposts: 'репосты',
      comments: 'комментарии',
      tracks: 'треки',
    };
    return `Все ${labelMap[key]} (${viewAllMatch[1].trim()})`;
  }

  // "Language: English (US)" footer selector
  if (/^Language:\s*English/i.test(trimmed)) {
    return 'Язык: Русский (ouWave)';
  }

  // "Comment at 0:23" -> "Комментарий на 0:23"
  const commentAtMatch = trimmed.match(/^Comment\s+at\s+(\d{1,2}:\d{2}(?::\d{2})?)$/i);
  if (commentAtMatch) {
    return `Комментарий на ${commentAtMatch[1]}`;
  }

  // "at 0:06" -> "на 0:06"
  const atTimeMatch = trimmed.match(/^at\s+(\d{1,2}:\d{2}(?::\d{2})?)$/i);
  if (atTimeMatch) {
    return `на ${atTimeMatch[1]}`;
  }

  // "23 COMMENTS" / "23 comments"
  const upperCommentsMatch = trimmed.match(/^([\d,.\s]+)\s+COMMENTS$/);
  if (upperCommentsMatch) {
    const num = Number.parseFloat(upperCommentsMatch[1].replace(/[,\s]/g, ''));
    return `${upperCommentsMatch[1].trim()} ${pluralRu(num, 'КОММЕНТАРИЙ', 'КОММЕНТАРИЯ', 'КОММЕНТАРИЕВ')}`;
  }

  // "0% of uploads used" / "35% of uploads used"
  const uploadsPctMatch = trimmed.match(/^(\d+(?:\.\d+)?)%\s+of\s+uploads\s+used$/i);
  if (uploadsPctMatch) {
    return `${uploadsPctMatch[1]}% лимита загрузок использовано`;
  }

  // "N of M uploads used"
  const uploadsCountMatch = trimmed.match(/^(\d+)\s+of\s+(\d+)\s+uploads\s+used$/i);
  if (uploadsCountMatch) {
    return `Использовано ${uploadsCountMatch[1]} из ${uploadsCountMatch[2]} загрузок`;
  }

  // "email@domain.com (Primary)" -> "email@domain.com (Основной)"
  const primaryEmailMatch = trimmed.match(/^(.+?)\s*\(Primary\)$/i);
  if (primaryEmailMatch) {
    return `${primaryEmailMatch[1].trim()} (Основной)`;
  }

  // "Not available in <Country>" -> "Недоступно в <Страна>"
  const COUNTRY_PREP_RU: Record<string, string> = {
    'russian federation': 'России',
    russia: 'России',
    belarus: 'Беларуси',
    ukraine: 'Украине',
    kazakhstan: 'Казахстане',
    uzbekistan: 'Узбекистане',
    georgia: 'Грузии',
    armenia: 'Армении',
    azerbaijan: 'Азербайджане',
    'united states': 'США',
    'united states of america': 'США',
    usa: 'США',
    'united kingdom': 'Великобритании',
    uk: 'Великобритании',
    germany: 'Германии',
    france: 'Франции',
    italy: 'Италии',
    spain: 'Испании',
    poland: 'Польше',
    netherlands: 'Нидерландах',
    canada: 'Канаде',
    australia: 'Австралии',
    japan: 'Японии',
    'south korea': 'Южной Корее',
    china: 'Китае',
    turkey: 'Турции',
    türkiye: 'Турции',
    brazil: 'Бразилии',
    india: 'Индии',
    finland: 'Финляндии',
    sweden: 'Швеции',
    norway: 'Норвегии',
    latvia: 'Латвии',
    lithuania: 'Литве',
    estonia: 'Эстонии',
  };
  const notAvailMatch = trimmed.match(/^Not available in\s+(.+)$/i);
  if (notAvailMatch) {
    const rawCountry = notAvailMatch[1].trim().replace(/\.$/, '');
    const mapped = COUNTRY_PREP_RU[rawCountry.toLowerCase()];
    return `Недоступно в ${mapped ?? rawCountry}`;
  }

  // "Updated X ago"
  const updatedMatch = trimmed.match(/^Updated\s+(.+)$/i);
  if (updatedMatch) {
    const inner = translateDynamicString(updatedMatch[1]);
    if (inner) return `Обновлено ${inner}`;
  }

  // "10 tracks" / "1 track" inside labels with minor whitespace/case differences
  return null;
}
