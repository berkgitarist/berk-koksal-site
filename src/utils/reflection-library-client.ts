import { initReflectionFulltext } from './reflection-fulltext-client.ts';
import { getLibraryMatches, getMatchingReferences, parseResearchQuery, getReferenceCounts, getArchivePeriods, chooseRandomReflection, type ResearchFilters, type ReferenceScope, type LibrarySearchItem } from './reflection-library.ts';
import { REFLECTION_TOPICS, SURAH_VERSE_COUNTS, isValidSurah, parseVerseReference, type ReflectionLanguage, type ReflectionTopic } from './reflection-metadata.ts';

/** Progressive enhancement: the server-rendered archive is always usable. */
export function initReflectionLibrary(root: HTMLElement): void {
  if (root.dataset.libraryReady === 'true') return;
  const input = root.querySelector<HTMLInputElement>('[data-library-search]');
  const controls = root.querySelector<HTMLElement>('[data-library-controls]');
  const indexNode = root.querySelector<HTMLScriptElement>('[data-library-index]');
  if (!input || !controls || !indexNode) return;

  let items: LibrarySearchItem[];
  try {
    items = JSON.parse(indexNode.textContent ?? '[]') as LibrarySearchItem[];
    if (!Array.isArray(items)) throw new Error('Invalid library index');
  } catch (error) {
    // Leave all articles visible and the controls hidden if initialization fails.
    console.error('Reflection library index could not be read.', error);
    return;
  }
  const lang: ReflectionLanguage = root.dataset.lang === 'tr' ? 'tr' : 'en';
  const validTopics = new Set<string>(REFLECTION_TOPICS);
  const selected = new Set<ReflectionTopic>();
  const cards = Array.from(root.querySelectorAll<HTMLElement>('[data-library-card]'));
  const nav = Array.from(root.querySelectorAll<HTMLElement>('[data-library-nav]'));
  const topicButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-library-topic]'));
  const availableTopics = new Set(topicButtons.map((button) => button.dataset.libraryTopic));
  const counts = Array.from(root.querySelectorAll<HTMLElement>('[data-library-count]'));
  const numberCounts = Array.from(root.querySelectorAll<HTMLElement>('[data-library-count-number]'));
  const heading = root.querySelector<HTMLElement>('[data-library-heading]');
  const empty = root.querySelector<HTMLElement>('[data-library-empty]');
  const selectedCount = root.querySelector<HTMLElement>('[data-library-selected]');
  const topicDetails = root.querySelector<HTMLDetailsElement>('[data-library-topics]');
  const allAnchors = new Set(items.map((item) => item.anchorId));
  const countLabel = root.dataset.countLabel ?? (lang === 'tr' ? 'yazı' : 'articles');
  const singularLabel = root.dataset.countSingular ?? countLabel;
  let frame = 0;
  const surahInput = root.querySelector<HTMLSelectElement>('[data-library-surah]');
  const verseInput = root.querySelector<HTMLSelectElement>('[data-library-verse]');
  const scopeInput = root.querySelector<HTMLSelectElement>('[data-library-scope]');
  const periodInput = root.querySelector<HTMLSelectElement>('[data-library-period]');
  const sortInput = root.querySelector<HTMLSelectElement>('[data-library-sort]');
  const researchDetails = root.querySelector<HTMLDetailsElement>('[data-library-research]');
  const researchCount = root.querySelector<HTMLElement>('[data-library-research-count]');
  const queryError = root.querySelector<HTMLElement>('[data-library-query-error]');
  const randomButton = root.querySelector<HTMLButtonElement>('[data-library-random]');
  const datePeriods = new Set(getArchivePeriods(items).map(([period]) => period));
  const referenceCounts = new Map<ReferenceScope, ReturnType<typeof getReferenceCounts>>();
  const byAnchor = new Map(items.map((item) => [item.anchorId, item]));
  let matches: LibrarySearchItem[] = [];
  let filters: ResearchFilters = {};
  let previousScope: ReferenceScope | undefined;
  let previousSurah: number | undefined;
  let lastSort: 'newest' | 'oldest' = 'newest';
  const fulltext = initReflectionFulltext(root, lang, items.length);

  function syncResearchControls(force = false): void {
    const scope = filters.scope ?? 'all';
    let counts = referenceCounts.get(scope);
    if (!counts) { counts = getReferenceCounts(items, scope); referenceCounts.set(scope, counts); }
    if (scopeInput) scopeInput.value = scope;
    if (surahInput) {
      surahInput.value = filters.surah === undefined ? '' : String(filters.surah);
      if (force || scope !== previousScope) {
        for (const option of Array.from(surahInput.options)) {
          if (option.dataset.surahLabel) option.textContent = `${option.dataset.surahLabel} (${counts.surahs.get(Number(option.value)) ?? 0})`;
        }
      }
    }
    if (verseInput) {
      const surah = filters.surah;
      if (force || scope !== previousScope || surah !== previousSurah) {
        const option = (value: string, label: string) => {
          const node = verseInput.ownerDocument.createElement('option');
          node.value = value; node.textContent = label; return node;
        };
        const options = [option('', surah === undefined ? (verseInput.dataset.disabledLabel ?? '') : (verseInput.dataset.allLabel ?? ''))];
        if (surah !== undefined) {
          for (let v = 1; v <= SURAH_VERSE_COUNTS[surah - 1]; v++) {
            const ref = `${surah}:${v}`;
            options.push(option(ref, `${ref} (${counts.verses.get(ref) ?? 0})`));
          }
        }
        verseInput.replaceChildren(...options);
        verseInput.disabled = surah === undefined;
      }
      verseInput.value = filters.verse ?? '';
    }
    if (periodInput) periodInput.value = filters.period ?? '';
    if (sortInput) sortInput.value = filters.sort ?? 'newest';
    previousScope = scope; previousSurah = filters.surah;
  }

  function readResearchControls(): void {
    const surah = Number(surahInput?.value);
    const verse = parseVerseReference(verseInput?.value ?? '');
    const scope = scopeInput?.value;
    const period = periodInput?.value;
    filters = {
      surah: isValidSurah(surah) ? surah : undefined,
      verse: verse && verse.surah === surah ? `${verse.surah}:${verse.verse}` : undefined,
      scope: scope === 'primary' || scope === 'related' ? scope : 'all',
      period: period && datePeriods.has(period) ? period : undefined,
      sort: sortInput?.value === 'oldest' ? 'oldest' : 'newest',
    };
  }

  // Reorder the original nodes (not HTML copies) only when sort changes.
  // This preserves the card links, old anchor IDs, event handlers and quick access.
  function reorderIfNeeded(): void {
    const sort = filters.sort ?? 'newest';
    if (sort === lastSort) return;
    const order = sort === 'oldest' ? [...items].sort((a,b) => a.publishDate.localeCompare(b.publishDate)) : items;
    const rank = new Map(order.map((item, index) => [item.anchorId, index]));
    const reorder = (nodes: HTMLElement[], key: 'libraryCard' | 'libraryNav') => {
      const groups = new Map<HTMLElement, HTMLElement[]>();
      for (const node of nodes) {
        const parent = node.parentElement;
        if (!parent) continue;
        const group = groups.get(parent) ?? []; group.push(node); groups.set(parent, group);
      }
      for (const [parent, group] of groups) {
        group.sort((a,b) => (rank.get(a.dataset[key] ?? '') ?? Infinity) - (rank.get(b.dataset[key] ?? '') ?? Infinity));
        for (const node of group) {
          parent.appendChild(node);
          if (key === 'libraryNav') {
            const number = node.querySelector<HTMLElement>('.article-nav-number');
            const index = rank.get(node.dataset.libraryNav ?? '');
            if (number && index !== undefined) number.textContent = String(index + 1).padStart(2, '0');
          }
        }
      }
    };
    reorder(cards, 'libraryCard'); reorder(nav, 'libraryNav');
    lastSort = sort;
  }


  function readLocation(): void {
    const params = new URL(window.location.href).searchParams;
    input!.value = (params.get('q') ?? '').slice(0, 240);
    selected.clear();
    for (const value of params.getAll('topic')) {
      if (validTopics.has(value) && availableTopics.has(value)) selected.add(value as ReflectionTopic);
    }
    const surah = Number(params.get('surah'));
    const verse = parseVerseReference(params.get('verse') ?? '');
    const scope = params.get('scope');
    const period = params.get('date') ?? '';
    const selectedSurah = isValidSurah(surah) ? surah : verse?.surah;
    filters = {
      surah: selectedSurah,
      verse: verse && verse.surah === selectedSurah ? `${verse.surah}:${verse.verse}` : undefined,
      scope: scope === 'primary' || scope === 'related' ? scope : 'all',
      period: datePeriods.has(period) ? period : undefined,
      sort: params.get('sort') === 'oldest' ? 'oldest' : 'newest',
    };
    syncResearchControls(true);
    if (researchDetails && (filters.surah !== undefined || filters.period || filters.scope !== 'all' || filters.sort === 'oldest')) researchDetails.open = true;
  }

  function writeLocation(visible: Set<string>): void {
    const url = new URL(window.location.href);
    url.searchParams.delete('q');
    url.searchParams.delete('topic');
    for (const key of ['surah','verse','scope','date','sort']) url.searchParams.delete(key);
    const query = input!.value.trim();
    if (query) url.searchParams.set('q', query);
    for (const topic of selected) url.searchParams.append('topic', topic);
    if (filters.surah !== undefined) url.searchParams.set('surah', String(filters.surah));
    if (filters.verse) url.searchParams.set('verse', filters.verse);
    if (filters.scope && filters.scope !== 'all') url.searchParams.set('scope', filters.scope);
    if (filters.period) url.searchParams.set('date', filters.period);
    if (filters.sort === 'oldest') url.searchParams.set('sort', filters.sort);
    // Do not keep a fragment pointing to a currently hidden article.
    const anchor = url.hash.slice(1);
    if (allAnchors.has(anchor) && !visible.has(anchor)) url.hash = '';
    if (url.href !== window.location.href) history.replaceState(history.state, '', url);
  }

  function render(updateUrl = false): void {
    const parsed = parseResearchQuery(input!.value, lang);
    matches = getLibraryMatches(items, input!.value, [...selected], lang, filters);
    const visible = new Set(matches.map((item) => item.anchorId));
    reorderIfNeeded();
    for (const card of cards) {
      const id = card.dataset.libraryCard ?? '';
      card.hidden = !visible.has(id);
      const badge = card.querySelector<HTMLElement>('[data-library-match]');
      if (!badge) continue;
      const item = byAnchor.get(id);
      const refs = !card.hidden && item ? getMatchingReferences(item, parsed, filters) : {primary:[],related:[]};
      for (const key of ['primary','related'] as const) {
        const label = badge.querySelector<HTMLElement>(`[data-library-match-${key}]`);
        if (!label) continue;
        label.hidden = refs[key].length === 0;
        label.textContent = refs[key].length ? `${label.dataset.label ?? ''}: ${refs[key].join(', ')}` : '';
      }
      badge.hidden = refs.primary.length + refs.related.length === 0;
    }
    if (queryError) queryError.hidden = !parsed.invalid;
    if (randomButton) randomButton.disabled = matches.length === 0;
    const advancedCount = Number(filters.surah !== undefined) + Number(filters.verse !== undefined) + Number(!!filters.period) + Number(!!filters.scope && filters.scope !== 'all') + Number(filters.sort === 'oldest');
    if (researchCount) {
      researchCount.hidden = advancedCount === 0;
      researchCount.textContent = `(${advancedCount})`;
    }
    for (const row of nav) {
      row.hidden = !visible.has(row.dataset.libraryNav ?? '');
      if (row.hidden) row.querySelector('a[aria-current]')?.removeAttribute('aria-current');
    }
    for (const button of topicButtons) {
      const value = button.dataset.libraryTopic ?? '';
      button.setAttribute('aria-pressed', String(value ? selected.has(value as ReflectionTopic) : selected.size === 0));
    }
    for (const count of counts) count.textContent = `${matches.length} ${matches.length === 1 ? singularLabel : countLabel}`;
    for (const count of numberCounts) count.textContent = String(matches.length);
    if (heading) heading.textContent = input!.value.trim() || selected.size > 0 || advancedCount > 0
      ? root.dataset.resultsLabel ?? '' : root.dataset.latestLabel ?? '';
    if (empty) empty.hidden = matches.length !== 0 || items.length === 0;
    if (selectedCount) {
      selectedCount.hidden = selected.size === 0;
      selectedCount.textContent = `(${selected.size})`;
    }
    if (updateUrl) writeLocation(visible);
    fulltext?.updateCandidates(matches);
  }

  function schedule(): void {
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { frame = 0; render(true); });
  }

  readLocation();
  if (topicDetails && window.matchMedia('(max-width: 640px)').matches && selected.size === 0) {
    topicDetails.open = false;
  }
  render();
  root.dataset.libraryReady = 'true';
  controls.hidden = false;
  input.addEventListener('input', schedule);
  root.querySelector('[data-library-form]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    render(true);
  });
  for (const button of topicButtons) {
    button.addEventListener('click', () => {
      const value = button.dataset.libraryTopic ?? '';
      if (!value) selected.clear();
      else if (validTopics.has(value)) {
        const topic = value as ReflectionTopic;
        if (selected.has(topic)) selected.delete(topic);
        else selected.add(topic);
      }
      render(true);
    });
  }
  root.querySelectorAll<HTMLButtonElement>('[data-library-reset]').forEach((button) => {
    button.addEventListener('click', () => {
      input.value = '';
      fulltext?.clear();
      selected.clear();
      filters = {};
      syncResearchControls(true);
      render(true);
      input.focus();
    });
  });
  for (const select of [surahInput, verseInput, scopeInput, periodInput, sortInput]) {
    select?.addEventListener('change', () => { readResearchControls(); syncResearchControls(); render(true); });
  }
  randomButton?.addEventListener('click', () => {
    // Re-evaluate even if an input frame has not yet rendered.
    const item = chooseRandomReflection(getLibraryMatches(items, input.value, [...selected], lang, filters));
    if (item?.href && item.href.startsWith('/') && !item.href.startsWith('//')) window.location.assign(item.href);
  });
  window.addEventListener('popstate', () => { readLocation(); fulltext?.restore(); render(); });
}
