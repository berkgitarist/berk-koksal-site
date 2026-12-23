import { articlePath, fulltextOptions, isAllowedFulltextResult, type FulltextEngine, type FulltextResult } from './reflection-fulltext.ts';
import type { ReflectionLanguage } from './reflection-metadata.ts';
import type { LibrarySearchItem } from './reflection-library.ts';

const PAGE_SIZE = 8;
const QUERY_PARAM = 'text';
let enginePromise: Promise<FulltextEngine> | undefined;
function loadEngine(): Promise<FulltextEngine> {
  // Runtime-generated asset, not part of Vite's source module graph.
  const moduleUrl = '/pagefind/pagefind.js';
  return enginePromise ??= import(/* @vite-ignore */ moduleUrl).then((engine) => {
    if (typeof engine.search !== 'function') throw new Error('Missing Pagefind search API');
    return engine as FulltextEngine;
  }).catch((error) => { enginePromise = undefined; throw error; });
}

const text = {
  tr: { loading: 'Metinlerde aranıyor…', empty: 'Tam metin aramasında sonuç bulunamadı.', error: 'Tam metin araması şu anda kullanılamıyor. Yerelde npm run build ve npm run preview ile aç. Yukarıdaki arşiv araması çalışmaya devam eder.', short: 'En az iki karakter gir.', result: 'tam metin sonucu', read: 'Tefekkürü oku', page: 'Sayfa', of: '/', missing: 'Bazı sonuçlar gösterilemedi. Arama indeksini yeniden oluşturmayı dene.' },
  en: { loading: 'Searching the articles…', empty: 'No full-text results found.', error: 'Full-text search is currently unavailable. Locally, run npm run build and npm run preview. The archive search above still works.', short: 'Enter at least two characters.', result: 'full-text results', read: 'Read reflection', page: 'Page', of: '/', missing: 'Some results could not be displayed. Try rebuilding the search index.' },
};

export interface FulltextController {
  updateCandidates(items: readonly LibrarySearchItem[]): void;
  restore(): void;
  clear(): void;
}

/** Only the visible result page is hydrated; no article bodies are preloaded. */
export function initReflectionFulltext(root: HTMLElement, lang: ReflectionLanguage, total: number, getEngine = loadEngine): FulltextController | undefined {
  const panel = root.querySelector<HTMLDetailsElement>('[data-fulltext-panel]');
  const form = root.querySelector<HTMLFormElement>('[data-fulltext-form]');
  const input = root.querySelector<HTMLInputElement>('[data-fulltext-input]');
  const status = root.querySelector<HTMLElement>('[data-fulltext-status]');
  const list = root.querySelector<HTMLElement>('[data-fulltext-list]');
  const nav = root.querySelector<HTMLElement>('[data-fulltext-pages]');
  const prev = root.querySelector<HTMLButtonElement>('[data-fulltext-prev]');
  const next = root.querySelector<HTMLButtonElement>('[data-fulltext-next]');
  const pageLabel = root.querySelector<HTMLElement>('[data-fulltext-page]');
  if (!panel || !form || !input || !status || !list || !nav || !prev || !next || !pageLabel) return;
  const copy = text[lang];
  const doc = root.ownerDocument;
  let allowed = new Set<string>();
  let signature = '';
  let results: FulltextResult[] = [];
  let page = 0;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let initialized = false;

  function syncUrl() {
    const url = new URL(window.location.href);
    const q = input!.value.trim();
    if (q) url.searchParams.set(QUERY_PARAM, q); else url.searchParams.delete(QUERY_PARAM);
    if (url.href !== window.location.href) history.replaceState(history.state, '', url);
  }
  function invalidate() {
    ++revision;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    results = []; page = 0;
    list!.replaceChildren(); nav!.hidden = true;
  }
  // Parse only the library-generated excerpt in an inert template, recreating text and MARK nodes.
  function appendExcerpt(parent: HTMLElement, excerpt: string) {
    const template = doc.createElement('template');
    template.innerHTML = excerpt;
    for (const child of Array.from(template.content.childNodes)) {
      if (child.nodeType === 1 && (child as Element).tagName === 'MARK') {
        const mark = doc.createElement('mark'); mark.textContent = child.textContent; parent.append(mark);
      } else parent.append(doc.createTextNode(child.textContent ?? ''));
    }
  }
  async function displayPage(token: number) {
    const pageCount = Math.ceil(results.length / PAGE_SIZE);
    const slice = results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    list!.replaceChildren(); nav!.hidden = true;
    status!.textContent = copy.loading;
    const values = await Promise.allSettled(slice.map((hit) => hit.data()));
    if (token !== revision) return;
    let missing = 0;
    const seen = new Set<string>();
    for (const value of values) {
      if (value.status !== 'fulfilled') { missing++; continue; }
      const data = value.value;
      if (!data || typeof data.url !== 'string') { missing++; continue; }
      const path = isAllowedFulltextResult(data.url, lang, allowed);
      if (!path || seen.has(path)) { missing++; continue; }
      seen.add(path);
      const li = doc.createElement('li'); li.className = 'fulltext-result';
      const title = doc.createElement('a'); title.className = 'fulltext-title';
      title.href = path; title.textContent = data.meta?.title || path;
      li.append(title);
      if (data.excerpt || data.plain_excerpt) {
        const snippet = doc.createElement('p'); snippet.className = 'fulltext-excerpt';
        appendExcerpt(snippet, data.excerpt || data.plain_excerpt || ''); li.append(snippet);
      }
      const read = doc.createElement('a'); read.href = path; read.className = 'fulltext-read'; read.textContent = `${copy.read} →`; li.append(read);
      list!.append(li);
    }
    status!.textContent = `${results.length} ${copy.result}${missing ? ` · ${copy.missing}` : ''}`;
    if (pageCount > 1) {
      nav!.hidden = false;
      prev!.disabled = page === 0; next!.disabled = page >= pageCount - 1;
      pageLabel!.textContent = `${copy.page} ${page + 1} ${copy.of} ${pageCount}`;
    }
  }
  async function search(token: number) {
    const query = input!.value.trim();
    if (!query) { status!.textContent = ''; return; }
    if (query.length < 2) { status!.textContent = copy.short; return; }
    const options = fulltextOptions(lang, [...allowed], total);
    if (!options) { status!.textContent = copy.empty; return; }
    status!.textContent = copy.loading;
    try {
      const engine = await getEngine();
      if (token !== revision) return;
      const response = await engine.search(query, options);
      if (token !== revision) return;
      results = response.results;
      if (!results.length) { status!.textContent = copy.empty; return; }
      await displayPage(token);
    } catch (error) {
      if (token !== revision) return;
      console.warn('Reflection full-text search failed.', error);
      status!.textContent = copy.error;
    }
  }
  function schedule(immediate = false, updateUrl = false) {
    invalidate();
    if (updateUrl) syncUrl();
    if (!input!.value.trim()) { status!.textContent = ''; return; }
    status!.textContent = copy.loading;
    const token = revision;
    if (immediate) void search(token);
    else timer = setTimeout(() => { timer = undefined; void search(token); }, 300);
  }
  function restore() {
    input!.value = (new URL(window.location.href).searchParams.get(QUERY_PARAM) ?? '').slice(0, 240);
    if (input!.value.trim()) panel!.open = true;
    if (initialized) schedule(true);
  }
  restore();
  input.addEventListener('input', () => schedule(false, true));
  form.addEventListener('submit', (event) => { event.preventDefault(); schedule(true, true); });
  function changePage(delta: number) {
    const target = page + delta;
    if (target < 0 || target >= Math.ceil(results.length / PAGE_SIZE)) return;
    page = target;
    const token = ++revision;
    void displayPage(token).catch(() => { if (token === revision) status!.textContent = copy.error; });
  }
  prev.addEventListener('click', () => changePage(-1));
  next.addEventListener('click', () => changePage(1));
  root.querySelector('[data-fulltext-clear]')?.addEventListener('click', () => { input.value = ''; schedule(true, true); input.focus(); });
  return {
    updateCandidates(items) {
      const paths = items.map((item) => articlePath(item.href, lang)).filter((path): path is string => !!path);
      const key = JSON.stringify([...new Set(paths)].sort());
      if (initialized && signature === key) return;
      initialized = true; signature = key; allowed = new Set(paths);
      schedule(true);
    },
    restore,
    clear() { input.value = ''; schedule(true, true); },
  };
}
