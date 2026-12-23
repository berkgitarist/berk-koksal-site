export type AudioLanguage = 'tr' | 'en';
export type ReaderStatus = 'idle' | 'playing' | 'paused' | 'finished' | 'error';
export interface ReadingChunk { text: string; section: number; block: Element | null }
export interface ReadingSection { label: string; start: number }
export interface ReadingPlan { chunks: ReadingChunk[]; sections: ReadingSection[]; signature: string }

export function normalizeReadingText(text: string): string {
  // Omit Arabic script from the audio only, not from the original article.
  return text.replace(/[\p{Script=Arabic}\u064b-\u065f\u0670\u06d6-\u06ed]+/gu, ' ')
    .replace(/\s+/gu, ' ').trim();
}

/** Short requests avoid very long browser utterances. Split on sentences where possible. */
export function splitReadingText(text: string, lang: AudioLanguage, limit = 220): string[] {
  const clean = normalizeReadingText(text);
  if (!clean || !/[\p{L}\p{N}]/u.test(clean)) return [];
  const max = Math.max(32, Math.floor(limit));
  let sentences: string[];
  if (typeof Intl.Segmenter === 'function') {
    sentences = Array.from(new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(clean), s => s.segment.trim());
  } else {
    sentences = clean.split(/(?<=[.!?])\s+(?=[\p{Lu}\d])/u);
  }
  const out: string[] = [];
  let pending = '';
  function flush() { if (pending) out.push(pending); pending = ''; }
  for (const sentence of sentences) {
    if (!sentence) continue;
    if (sentence.length <= max) {
      if (pending.length + sentence.length + 1 > max) flush();
      pending = pending ? `${pending} ${sentence}` : sentence;
      continue;
    }
    flush();
    for (const word of sentence.split(/\s+/u)) {
      if (word.length > max) {
        flush();
        // Rare long tokens (e.g. a URL); never split a Unicode code point.
        let piece = '';
        for (const char of word) { if (piece.length + char.length > max) { out.push(piece); piece = ''; } piece += char; }
        pending = piece;
      } else {
        if (pending.length + word.length + 1 > max) flush();
        pending = pending ? `${pending} ${word}` : word;
      }
    }
    flush();
  }
  flush();
  return out.filter(t => /[\p{L}\p{N}]/u.test(t));
}

const SKIP = new Set(['SCRIPT','STYLE','NOSCRIPT','TEMPLATE','SVG','IMG','VIDEO','AUDIO','BUTTON','INPUT','SELECT','TEXTAREA','IFRAME','CANVAS']);
const BLOCK = new Set(['ADDRESS','ARTICLE','ASIDE','BLOCKQUOTE','CAPTION','DD','DETAILS','DIV','DL','DT','FIGCAPTION','FIGURE','FOOTER','H1','H2','H3','H4','H5','H6','HEADER','HR','LI','MAIN','NAV','OL','P','PRE','SECTION','SUMMARY','TABLE','TBODY','TD','TH','THEAD','TR','UL']);
const LANG_LABELS = /^(?:Arapça|Arabic|Reşat Halife[’']nin Yetkilendirilmiş İngilizce Çevirisi|Rashad Khalifa[’']s Authorized English Translation|Yetkilendirilmiş İngilizce Çevirinin Türkçe çevirisi|The Turkish translation of the Authorized English Translation)\s*:?$/iu;

export function baseLanguage(lang: string): string { return lang.trim().toLowerCase().split(/[-_]/)[0] ?? ''; }

/** Only the rendered article. Includes collapsed summary content, skips explicitly foreign-language nodes. */
export function buildReadingPlan(root: Element, lang: AudioLanguage): ReadingPlan {
  const chunks: ReadingChunk[] = [];
  const sections: ReadingSection[] = [{ label: lang === 'tr' ? 'Başlangıç' : 'Beginning', start: 0 }];
  let buffer = '';
  let owner: Element | null = null;
  let section = 0;
  function flush() {
    const text = normalizeReadingText(buffer);
    // Suppress language captions only when the following translation is intentionally excluded.
    const skipCaption = LANG_LABELS.test(text) && (/^(?:Arapça|Arabic)\s*:?$/iu.test(text) || (lang === 'tr' ? /(?:Reşat Halife|Rashad Khalifa)/iu.test(text) : /(?:Türkçe|Turkish translation)/iu.test(text)));
    if (!skipCaption) for (const part of splitReadingText(text, lang)) chunks.push({ text: part, section, block: owner });
    buffer = ''; owner = null;
  }
  function walk(node: Node, block: Element) {
    if (node.nodeType === 3) { if (owner !== block) { flush(); owner = block; } buffer += node.nodeValue ?? ''; return; }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    const explicitLang = baseLanguage(el.getAttribute('lang') ?? '');
    if (SKIP.has(tag) || el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('data-audio-ignore') || (explicitLang && explicitLang !== lang)) { flush(); return; }
    if (tag === 'BR') { buffer += ' '; return; }
    const isBlock = BLOCK.has(tag);
    if (isBlock) flush();
    if (tag === 'H2') {
      const title = normalizeReadingText(el.textContent ?? '');
      if (title) {
        if (sections[section].start === chunks.length) sections[section].label = title;
        else { sections.push({ label: title, start: chunks.length }); section = sections.length - 1; }
      }
    }
    for (const child of Array.from(el.childNodes)) walk(child, isBlock ? el : block);
    if (isBlock) flush();
  }
  for (const child of Array.from(root.childNodes)) walk(child, root);
  flush();
  // Stable bookmark key even if the text is edited without changing the URL.
  let hash = 2166136261;
  for (const chunk of chunks) for (const char of `${chunk.text}\n`) { hash ^= char.codePointAt(0)!; hash = Math.imul(hash, 16777619); }
  return { chunks, sections: sections.filter(s => s.start < chunks.length), signature: `v1-${chunks.length}-${(hash >>> 0).toString(16)}` };
}

export function matchingVoices(voices: SpeechSynthesisVoice[], lang: AudioLanguage): SpeechSynthesisVoice[] {
  return voices.filter(v => baseLanguage(v.lang) === lang).sort((a,b) => Number(b.localService)-Number(a.localService) || Number(b.default)-Number(a.default) || a.name.localeCompare(b.name));
}
export interface ReaderSnapshot { status: ReaderStatus; index: number; total: number; error: string }
interface ReaderOptions {
  synth: Pick<SpeechSynthesis, 'speak' | 'cancel' | 'resume' | 'paused'>;
  makeUtterance: (text: string) => SpeechSynthesisUtterance;
  chunks: ReadingChunk[];
  lang: AudioLanguage;
  getVoice: () => SpeechSynthesisVoice | undefined;
  getRate: () => number;
  onChange: (snapshot: ReaderSnapshot) => void;
  timeoutMs?: number;
  // Optional alternative engine; returns a cancel function for this exact request.
  useAlternative?: () => boolean;
  startAlternative?: (text: string, rate: number, end: () => void, error: (reason: string) => void) => () => void;
}

/** One active utterance at a time; stale browser events cannot move the bookmark. */
export function createReflectionReader(options: ReaderOptions) {
  const { synth, chunks } = options;
  let index = 0, status: ReaderStatus = 'idle', error = '';
  let current: object | null = null;
  let cancelAlternative: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const snapshot = (): ReaderSnapshot => ({ status, index, total: chunks.length, error });
  const notify = () => options.onChange(snapshot());
  function cancelCurrent() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (current) {
      current = null;
      const cancel = cancelAlternative; cancelAlternative = undefined;
      if (cancel) cancel(); else synth.cancel();
    }
  }
  function fail(reason: string) { cancelCurrent(); status = 'error'; error = reason; notify(); }
  function speakCurrent() {
    if (index >= chunks.length) { status = 'finished'; notify(); return; }
    if (options.useAlternative?.() && options.startAlternative) {
      const token = {}; current = token;
      const complete = () => {
        if (current !== token) return;
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined; current = null; cancelAlternative = undefined; index++;
        if (index >= chunks.length) { status = 'finished'; notify(); }
        else { notify(); speakCurrent(); }
      };
      timer = setTimeout(() => { if (current === token) fail('timeout'); }, options.timeoutMs ?? 300000);
      try {
        const cancel = options.startAlternative(chunks[index].text, Math.min(2.5, Math.max(.75, options.getRate() || 1)), complete, reason => { if (current === token) fail(reason); });
        if (current === token) cancelAlternative = cancel; else cancel();
      } catch { if (current === token) fail('alternative-error'); }
      return;
    }
    const voice = options.getVoice();
    if (!voice) { fail('voice-unavailable'); return; }
    try {
      const utterance = options.makeUtterance(chunks[index].text);
      utterance.voice = voice;
      utterance.lang = voice.lang || (options.lang === 'tr' ? 'tr-TR' : 'en-US');
      utterance.rate = Math.min(2.5, Math.max(0.75, options.getRate() || 1));
      current = utterance;
      utterance.onend = () => {
        if (current !== utterance) return;
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined; current = null; index++;
        if (index >= chunks.length) { status = 'finished'; notify(); }
        else { notify(); speakCurrent(); }
      };
      utterance.onerror = e => { if (current === utterance) fail(e.error || 'speech-error'); };
      // Do not depend on boundary events (not supported uniformly). A stuck request remains retryable.
      timer = setTimeout(() => { if (current === utterance) fail('timeout'); }, options.timeoutMs ?? 120000);
      if (synth.paused) synth.resume();
      synth.speak(utterance);
    } catch { fail('speech-error'); }
  }
  function play() {
    if (status === 'playing' || !chunks.length) return;
    if (index >= chunks.length) index = 0;
    status = 'playing'; error = ''; notify(); speakCurrent();
  }
  function pause() {
    if (status !== 'playing') return;
    cancelCurrent(); status = 'paused'; notify();
  }
  function seek(position: number) {
    cancelCurrent();
    index = Math.min(chunks.length, Math.max(0, Number.isFinite(position) ? Math.trunc(position) : 0));
    error = ''; status = index === chunks.length && chunks.length ? 'finished' : index ? 'paused' : 'idle'; notify();
  }
  return { play, pause, seek, stop: () => seek(0), snapshot };
}
