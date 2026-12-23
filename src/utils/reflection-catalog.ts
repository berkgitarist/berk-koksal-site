import { getReadingMinutes, getWritingHref } from './writings.ts';
import {
  isValidSurah,
  isValidVerseReference,
  parseVerseReference,
  REFLECTION_ID_PATTERN,
  type ReflectionLanguage,
  type ReflectionTopic,
} from './reflection-metadata.ts';

/** Structural types allow testing without Astro's generated content types. */
export interface ReflectionSource {
  id: string;
  body?: string;
  data: {
    title: string;
    description: string;
    publishDate: Date;
    updatedDate?: Date;
    language: ReflectionLanguage;
    category: string;
    image?: string;
    imageAlt?: string;
    tags?: readonly string[];
    featured?: boolean;
    draft?: boolean;
    author?: string;
    reflectionId?: string;
    primaryVerses?: readonly string[];
    relatedVerses?: readonly string[];
    topics?: readonly ReflectionTopic[];
  };
}

export function getPublishedReflectionEntries<T extends ReflectionSource>(
  entries: readonly T[],
  language?: ReflectionLanguage,
): T[] {
  return entries
    .filter(({ data }) => !data.draft && (!language || data.language === language))
    .sort((a, b) => b.data.publishDate.getTime() - a.data.publishDate.getTime());
}

export interface ReflectionCatalogItem {
  id: string;
  href: string;
  title: string;
  description: string;
  language: ReflectionLanguage;
  category: string;
  publishDate: string;
  image?: string;
  imageAlt?: string;
  tags: string[];
  readingMinutes: number;
  reflectionId: string | null;
  primaryVerses: string[];
  relatedVerses: string[];
  topics: ReflectionTopic[];
  metadataComplete: boolean;
  translationHref: string | null;
}

/** Build once from published content. Do not expose Markdown bodies in the catalog. */
export function buildReflectionCatalog(entries: readonly ReflectionSource[]): ReflectionCatalogItem[] {
  const catalog: ReflectionCatalogItem[] = getPublishedReflectionEntries(entries).map(({ id, data, body }) => ({
    id,
    href: getWritingHref(id, data.language),
    title: data.title,
    description: data.description,
    language: data.language,
    category: data.category,
    publishDate: data.publishDate.toISOString(),
    image: data.image,
    imageAlt: data.imageAlt,
    tags: [...(data.tags ?? [])],
    readingMinutes: getReadingMinutes(body),
    reflectionId: data.reflectionId && REFLECTION_ID_PATTERN.test(data.reflectionId) ? data.reflectionId : null,
    primaryVerses: [...(data.primaryVerses ?? [])],
    relatedVerses: [...(data.relatedVerses ?? [])],
    topics: [...(data.topics ?? [])],
    metadataComplete: !!data.reflectionId && REFLECTION_ID_PATTERN.test(data.reflectionId)
      && data.primaryVerses !== undefined && data.relatedVerses !== undefined && data.topics !== undefined,
    translationHref: null,
  }));

  const byId = new Map<string, ReflectionCatalogItem[]>();
  for (const item of catalog) {
    if (!item.reflectionId) continue;
    const group = byId.get(item.reflectionId) ?? [];
    group.push(item);
    byId.set(item.reflectionId, group);
  }
  for (const group of byId.values()) {
    // Never guess a translation or link an ambiguous/duplicate identity.
    if (group.length !== 2 || group[0].language === group[1].language) continue;
    group[0].translationHref = group[1].href;
    group[1].translationHref = group[0].href;
  }
  return catalog;
}

export function getReflectionCatalogStats(catalog: readonly ReflectionCatalogItem[]) {
  const tr = catalog.filter((item) => item.language === 'tr').length;
  const en = catalog.filter((item) => item.language === 'en').length;
  const paired = catalog.filter((item) => item.language === 'tr' && item.translationHref !== null).length;
  const complete = catalog.filter((item) => item.metadataComplete).length;
  return { tr, en, total: catalog.length, paired, metadataComplete: complete };
}

export interface ReflectionFilters {
  language?: ReflectionLanguage;
  /** Multiple topics are combined with AND. */
  topics?: readonly ReflectionTopic[];
  surah?: number;
  /** Canonical reference, e.g. 49:12. */
  verse?: string;
  scope?: 'all' | 'primary' | 'related';
}

/** Exact numeric reference matching, never substring matching. */
export function filterReflectionCatalog(catalog: readonly ReflectionCatalogItem[], filters: ReflectionFilters = {}) {
  if (filters.surah !== undefined && !isValidSurah(filters.surah)) return [];
  if (filters.verse !== undefined && !isValidVerseReference(filters.verse)) return [];
  return catalog.filter((item) => {
    if (filters.language && item.language !== filters.language) return false;
    if (filters.topics?.some((topic) => !item.topics.includes(topic))) return false;
    if (filters.surah === undefined && filters.verse === undefined) return true;
    const refs = filters.scope === 'primary' ? item.primaryVerses
      : filters.scope === 'related' ? item.relatedVerses
      : [...item.primaryVerses, ...item.relatedVerses];
    return refs.some((ref) => {
      const parsed = parseVerseReference(ref);
      return parsed !== null
        && (filters.surah === undefined || parsed.surah === filters.surah)
        && (filters.verse === undefined || ref === filters.verse);
    });
  });
}
