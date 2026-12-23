import type { ReflectionLanguage } from './reflection-metadata.ts';

export interface FulltextData {
  url: string;
  excerpt?: string;
  plain_excerpt?: string;
  meta?: { title?: string };
}
export interface FulltextResult { id: string; data(): Promise<FulltextData> }
export interface FulltextOptions {
  filters: { reflection_language: ReflectionLanguage; reflection_path?: { any: string[] } };
}
export interface FulltextEngine {
  search(query: string, options: FulltextOptions): Promise<{ results: FulltextResult[] }>;
}

/** Only same-site, single-article URLs in the selected language are valid. */
export function articlePath(value: string, lang: ReflectionLanguage): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\?#]/.test(value)) return null;
  let path: string;
  try { path = decodeURI(value); } catch { return null; }
  if (/[\\?#]/.test(path) || path.split('/').some((part) => part === '..' || part === '.')) return null;
  path = path.replace(/\/index\.html$/, '/').replace(/\/*$/, '/');
  const prefix = lang === 'tr' ? '/tr/writings/' : '/writings/';
  return path.startsWith(prefix) && path.length > prefix.length ? path : null;
}

export function fulltextOptions(lang: ReflectionLanguage, candidates: readonly string[], total: number): FulltextOptions | null {
  const paths = [...new Set(candidates.map((value) => articlePath(value, lang)).filter((path): path is string => !!path))];
  if (!paths.length) return null;
  return { filters: { reflection_language: lang, ...(paths.length < total ? { reflection_path: { any: paths } } : {}) } };
}

export function isAllowedFulltextResult(url: string, lang: ReflectionLanguage, candidates: ReadonlySet<string>): string | null {
  const path = articlePath(url, lang);
  return path && candidates.has(path) ? path : null;
}
