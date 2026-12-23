/** V1.0 controlled metadata vocabulary. Shared by content schema and library. */
export const REFLECTION_TOPICS = [
  'monotheism', 'submission', 'remembrance', 'knowledge', 'justice',
  'mercy', 'repentance', 'gratitude', 'ethics', 'humanity', 'creation',
  'hereafter', 'paradise', 'hell', 'trials', 'music', 'guidance',
  'technology', 'privacy', 'truthfulness',
] as const;

export type ReflectionTopic = (typeof REFLECTION_TOPICS)[number];
export type ReflectionLanguage = 'tr' | 'en';

export const REFLECTION_TOPIC_LABELS = {
  monotheism: { tr: 'Tevhid', en: 'Monotheism' },
  submission: { tr: 'Teslimiyet', en: 'Submission' },
  remembrance: { tr: 'Zikir ve Y\u00fcceltme', en: 'Remembrance & Glorification' },
  knowledge: { tr: 'Bilgi ve Teyit', en: 'Knowledge & Verification' },
  justice: { tr: 'Adalet', en: 'Justice' },
  mercy: { tr: 'Merhamet', en: 'Mercy' },
  repentance: { tr: 'T\u00f6vbe ve Ba\u011f\u0131\u015flanma', en: 'Repentance & Forgiveness' },
  gratitude: { tr: '\u015e\u00fck\u00fcr', en: 'Gratitude' },
  ethics: { tr: 'Ahlak ve Sorumluluk', en: 'Ethics & Responsibility' },
  humanity: { tr: '\u0130nsan ve Nefis', en: 'Humanity & Self' },
  creation: { tr: 'Yarat\u0131l\u0131\u015f', en: 'Creation' },
  hereafter: { tr: 'Ahiret', en: 'Hereafter' },
  paradise: { tr: 'Cennet', en: 'Paradise' },
  hell: { tr: 'Cehennem', en: 'Hell' },
  trials: { tr: '\u0130mtihan', en: 'Trials' },
  music: { tr: 'M\u00fczik ve Sanat', en: 'Music & Art' },
  guidance: { tr: 'Vahiy ve Rehberlik', en: 'Revelation & Guidance' },
  technology: { tr: 'Teknoloji ve \u0130nsan', en: 'Technology & Humanity' },
  privacy: { tr: 'Mahremiyet', en: 'Privacy' },
  truthfulness: { tr: 'Do\u011fruluk ve \u015eahitlik', en: 'Truthfulness & Testimony' },
} as const satisfies Record<ReflectionTopic, Record<ReflectionLanguage, string>>;

export const REFLECTION_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Conventional surah/verse numbering for reference bounds only, not a textual or theological assertion. */
export const SURAH_VERSE_COUNTS = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99,
  128, 111, 110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88, 69, 60,
  34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37,
  35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13,
  14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40,
  31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20,
  15, 21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4,
  7, 3, 6, 3, 5, 4, 5, 6,
] as const;

export function isValidSurah(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= SURAH_VERSE_COUNTS.length;
}

export function parseVerseReference(value: string): { surah: number; verse: number } | null {
  const match = /^([1-9][0-9]{0,2}):([1-9][0-9]{0,2})$/.exec(value);
  if (!match) return null;
  const surah = Number(match[1]);
  const verse = Number(match[2]);
  if (!isValidSurah(surah) || verse > SURAH_VERSE_COUNTS[surah - 1]) return null;
  return { surah, verse };
}

export function isValidVerseReference(value: string): boolean {
  return parseVerseReference(value) !== null;
}

export function hasUniqueValues<T>(values: readonly T[]): boolean {
  return new Set(values).size === values.length;
}
