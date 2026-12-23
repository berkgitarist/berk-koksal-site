import type { ReflectionCatalogItem } from './reflection-catalog.ts';
import {
  REFLECTION_TOPIC_LABELS, isValidVerseReference, isValidSurah, parseVerseReference,
  type ReflectionLanguage, type ReflectionTopic,
} from './reflection-metadata.ts';
import { findSurahByName } from './reflection-surahs.ts';

export type ReferenceScope = 'all' | 'primary' | 'related';
export type ArchiveSort = 'newest' | 'oldest';
export interface ResearchFilters {
  surah?: number;
  verse?: string;
  scope?: ReferenceScope;
  /** YYYY or YYYY-MM, derived from the publication date in UTC. */
  period?: string;
  sort?: ArchiveSort;
}
export interface LibrarySearchItem {
  anchorId: string;
  searchText: string;
  topics: ReflectionTopic[];
  verses: string[];
  primaryVerses: string[];
  relatedVerses: string[];
  publishDate: string;
  href: string;
}
interface VerseRange { surah: number; from: number; to: number }
export interface ResearchQuery {
  ranges: VerseRange[];
  words: string[];
  nameSurah?: number;
  explicitSurah: boolean;
  invalid: boolean;
}

export function normalizeLibraryText(value: string, lang: ReflectionLanguage): string {
  return value.toLocaleLowerCase(lang === 'tr' ? 'tr-TR' : 'en-US')
    .normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('\u0131', 'i')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function makeLibrarySearchItem(item: ReflectionCatalogItem, anchorId: string): LibrarySearchItem {
  const primaryVerses = [...new Set(item.primaryVerses)];
  const relatedVerses = [...new Set(item.relatedVerses)].filter((ref) => !primaryVerses.includes(ref));
  return {
    anchorId,
    searchText: normalizeLibraryText([
      item.title, item.description, item.category, ...item.tags,
      ...item.topics.map((topic) => REFLECTION_TOPIC_LABELS[topic][item.language]),
    ].join(' '), item.language),
    topics: [...item.topics],
    verses: [...primaryVerses, ...relatedVerses],
    primaryVerses, relatedVerses,
    publishDate: item.publishDate, href: item.href,
  };
}

/** Within a range, ANY indexed verse matches; multiple separate ranges are ANDed. */
export function parseResearchQuery(query: string, lang: ReflectionLanguage): ResearchQuery {
  const ranges: VerseRange[] = [];
  let invalid = false;
  const normalized = query.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15));
  const wordsOnly = normalized.replace(/(^|[^\p{L}\p{N}:])(\d+)\s*:\s*(\d+)(?:\s*[-–—]\s*(?:(\d+)\s*:\s*)?(\d+))?(?=$|[^\p{L}\p{N}:])/gu,
    (_match, prefix: string, s: string, first: string, endSurah: string | undefined, last: string | undefined) => {
      const surah = Number(s), from = Number(first), to = Number(last ?? first);
      if ((endSurah !== undefined && Number(endSurah) !== surah) || from > to ||
          !isValidVerseReference(`${surah}:${from}`) || !isValidVerseReference(`${surah}:${to}`)) invalid = true;
      else ranges.push({ surah, from, to });
      return prefix + ' ';
    });
  const prefix = (lang === 'tr' ? /^\s*(?:sure|sûre|surah)\s+(.+?)\s*$/iu : /^\s*surah\s+(.+?)\s*$/iu).exec(wordsOnly);
  const explicitSurah = !!prefix;
  const numericSurah = prefix && /^\d+$/.test(prefix[1]) ? Number(prefix[1]) : undefined;
  const nameSurah = numericSurah !== undefined && isValidSurah(numericSurah) ? numericSurah : findSurahByName(prefix?.[1] ?? wordsOnly.trim(), lang);
  if (explicitSurah && nameSurah === undefined) invalid = true;
  // A bare name may also be a normal word (e.g. 'insan'); retain text matches.
  const words = explicitSurah ? [] : normalizeLibraryText(wordsOnly, lang).split(' ').filter(Boolean);
  return { ranges, words, nameSurah, explicitSurah, invalid };
}

export function scopedReferences(item: LibrarySearchItem, scope: ReferenceScope = 'all'): readonly string[] {
  return scope === 'primary' ? item.primaryVerses : scope === 'related' ? item.relatedVerses : item.verses;
}
function matchesRange(ref: string, range: VerseRange): boolean {
  const parsed = parseVerseReference(ref);
  return !!parsed && parsed.surah === range.surah && parsed.verse >= range.from && parsed.verse <= range.to;
}
function matchesSurah(ref: string, surah: number): boolean {
  return parseVerseReference(ref)?.surah === surah;
}
export function hasReferenceCriteria(query: ResearchQuery, filters: ResearchFilters): boolean {
  return query.ranges.length > 0 || query.nameSurah !== undefined || filters.surah !== undefined || filters.verse !== undefined;
}

/** References actually responsible for a result, separated by their metadata scope. */
export function getMatchingReferences(item: LibrarySearchItem, query: ResearchQuery, filters: ResearchFilters = {}) {
  const relevant = (ref: string) => query.ranges.some((range) => matchesRange(ref, range)) ||
    (query.nameSurah !== undefined && matchesSurah(ref, query.nameSurah)) ||
    (filters.verse !== undefined ? ref === filters.verse : filters.surah !== undefined && matchesSurah(ref, filters.surah));
  return {
    primary: filters.scope === 'related' ? [] : item.primaryVerses.filter(relevant),
    related: filters.scope === 'primary' ? [] : item.relatedVerses.filter(relevant),
  };
}

export function getLibraryMatches(
  items: readonly LibrarySearchItem[], query: string, topics: readonly ReflectionTopic[], lang: ReflectionLanguage,
  filters: ResearchFilters = {},
): LibrarySearchItem[] {
  const parsed = parseResearchQuery(query, lang);
  if (parsed.invalid || (filters.surah !== undefined && !isValidSurah(filters.surah)) ||
    (filters.verse !== undefined && !isValidVerseReference(filters.verse)) ||
    (filters.surah !== undefined && filters.verse !== undefined && parseVerseReference(filters.verse)?.surah !== filters.surah) ||
    (filters.period && !/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(filters.period))) return [];
  const results = items.filter((item) => {
    if (!topics.every((topic) => item.topics.includes(topic))) return false;
    if (filters.period && !item.publishDate?.startsWith(filters.period)) return false;
    const refs = scopedReferences(item, filters.scope);
    if (filters.verse !== undefined && !refs.includes(filters.verse)) return false;
    if (filters.surah !== undefined && !refs.some((ref) => matchesSurah(ref, filters.surah!))) return false;
    if (!parsed.ranges.every((range) => refs.some((ref) => matchesRange(ref, range)))) return false;
    const textMatch = parsed.words.every((word) => item.searchText.includes(word));
    const nameMatch = parsed.nameSurah !== undefined && refs.some((ref) => matchesSurah(ref, parsed.nameSurah!));
    return parsed.explicitSurah ? nameMatch : textMatch || nameMatch;
  });
  return filters.sort === 'oldest' ? results.sort((a, b) => (a.publishDate ?? '').localeCompare(b.publishDate ?? '')) : results;
}

/** Count distinct articles, not mentions; counts refer to the entire language archive. */
export function getReferenceCounts(items: readonly LibrarySearchItem[], scope: ReferenceScope = 'all') {
  const surahs = new Map<number, number>();
  const verses = new Map<string, number>();
  for (const item of items) {
    const chapters = new Set<number>();
    for (const ref of new Set(scopedReferences(item, scope))) {
      const parsed = parseVerseReference(ref);
      if (!parsed) continue;
      chapters.add(parsed.surah);
      verses.set(ref, (verses.get(ref) ?? 0) + 1);
    }
    for (const chapter of chapters) surahs.set(chapter, (surahs.get(chapter) ?? 0) + 1);
  }
  return { surahs, verses };
}

export function getArchivePeriods(items: readonly LibrarySearchItem[]) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const date = item.publishDate;
    if (!date || !/^\d{4}-\d{2}-\d{2}T/.test(date)) continue;
    for (const key of [date.slice(0, 4), date.slice(0, 7)]) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort(([a], [b]) => b.slice(0, 4).localeCompare(a.slice(0, 4)) || a.length - b.length || b.localeCompare(a));
}

export function chooseRandomReflection(items: readonly LibrarySearchItem[], random = Math.random): LibrarySearchItem | undefined {
  return items.length ? items[Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)))] : undefined;
}
