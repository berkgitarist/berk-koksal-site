import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReflectionCatalog, filterReflectionCatalog, getPublishedReflectionEntries,
  getReflectionCatalogStats,
} from '../utils/reflection-catalog.ts';
import {
  REFLECTION_TOPICS, REFLECTION_TOPIC_LABELS, SURAH_VERSE_COUNTS, isValidVerseReference,
} from '../utils/reflection-metadata.ts';

const entry = (id, language, extra = {}) => ({
  id, body: 'Original article body, not part of catalog.',
  data: { title: id, description: 'Description', category: 'Quran Reflections',
    language, publishDate: new Date('2026-12-22T00:00:00Z'), ...extra },
});
const common = { reflectionId: 'giybet', primaryVerses: ['49:12'], relatedVerses: ['49:6'], topics: ['ethics', 'justice'] };
const tr = entry('giybet-tr', 'tr', common);
const en = entry('backbiting-en', 'en', { ...common, relatedVerses: ['49:1'] });
const old = entry('legacy-tr', 'tr', { publishDate: new Date('2026-11-01') });
const draft = entry('hidden-en', 'en', { draft: true });

test('controlled topics and reference validation', () => {
  assert.equal(REFLECTION_TOPICS.length, 20);
  assert.equal(Object.keys(REFLECTION_TOPIC_LABELS).length, 20);
  assert.equal(SURAH_VERSE_COUNTS.length, 114);
  for (const v of ['1:1', '2:286', '49:12', '114:6']) assert.equal(isValidVerseReference(v), true);
  for (const v of ['0:1', '115:1', '2:287', '49:0', '049:12', '49:12-13', '1:8']) assert.equal(isValidVerseReference(v), false);
});

test('published entries retain old content and exclude drafts', () => {
  assert.deepEqual(getPublishedReflectionEntries([old, draft, en, tr], 'tr').map(x => x.id), ['giybet-tr', 'legacy-tr']);
});

test('catalog is compact and bilingual links use shared identity', () => {
  const result = buildReflectionCatalog([old, draft, tr, en]);
  assert.deepEqual(getReflectionCatalogStats(result), { tr: 2, en: 1, total: 3, paired: 1, metadataComplete: 2 });
  assert.equal(result.find(x => x.id === tr.id).translationHref, '/writings/backbiting-en/');
  assert.equal(result.find(x => x.id === en.id).translationHref, '/tr/writings/giybet-tr/');
  assert.equal(result.find(x => x.id === old.id).metadataComplete, false);
  assert.equal(result.find(x => x.id === old.id).translationHref, null);
  assert.equal(result.some(x => Object.hasOwn(x, 'body')), false);
});

test('empty primaryVerses is explicit metadata, not missing', () => {
  const [item] = buildReflectionCatalog([entry('intention-tr', 'tr', { ...common, primaryVerses: [] })]);
  assert.equal(item.metadataComplete, true);
  assert.deepEqual(item.primaryVerses, []);
});

test('ambiguous identities do not produce translation links', () => {
  const duplicate = entry('duplicate-tr', 'tr', common);
  assert.ok(buildReflectionCatalog([tr, en, duplicate]).every(x => x.translationHref === null));
});

test('filters are exact, language scoped and respect primary versus related', () => {
  const result = buildReflectionCatalog([tr, en, old]);
  assert.deepEqual(filterReflectionCatalog(result, { verse: '49:1' }).map(x => x.id), ['backbiting-en']);
  assert.equal(filterReflectionCatalog(result, { verse: '49:1', scope: 'primary' }).length, 0);
  assert.equal(filterReflectionCatalog(result, { verse: '49:12', scope: 'primary', language: 'tr' }).length, 1);
  assert.equal(filterReflectionCatalog(result, { surah: 49, topics: ['ethics', 'justice'] }).length, 2);
  assert.equal(filterReflectionCatalog(result, { surah: 49, topics: ['ethics', 'mercy'] }).length, 0);
  assert.equal(filterReflectionCatalog(result, { verse: '49:0' }).length, 0);
  assert.equal(filterReflectionCatalog(result, { surah: 115 }).length, 0);
});
