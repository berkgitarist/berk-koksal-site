import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeReadingText, splitReadingText, buildReadingPlan, matchingVoices, createReflectionReader } from '../utils/reflection-audio.ts';

const txt = nodeValue => ({ nodeType: 3, nodeValue, textContent: nodeValue });
const elem = (tagName, attrs = {}, ...children) => ({
  nodeType: 1, tagName, childNodes: children.map(c => typeof c === 'string' ? txt(c) : c),
  getAttribute: name => attrs[name] ?? null,
  hasAttribute: name => Object.hasOwn(attrs, name),
  get textContent() { return this.childNodes.map(c => c.textContent).join(''); },
});
const local = { name: 'Local TR', lang: 'tr-TR', localService: true, default: false, voiceURI: 'tr-local' };
const online = { name: 'Online TR', lang: 'tr_TR', localService: false, default: true, voiceURI: 'tr-online' };
const en = { name: 'English', lang: 'en-US', localService: true, default: false, voiceURI: 'en-local' };

test('short segments preserve non-Arabic content, split long tokens without breaking code points', () => {
  const input = ('TANRI’yı anmak, müziği sevmek. İkinci cümle! ').repeat(100);
  const chunks = splitReadingText(input, 'tr', 100);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(c => c.length <= 100));
  assert.equal(chunks.join(' '), normalizeReadingText(input));
  const token = '𝄞'.repeat(100) + 'abc';
  const longWord = 'a'.repeat(1000);
  assert.equal(splitReadingText(longWord,'en', 100).join(''), longWord);
  assert.ok(splitReadingText(token,'en',100).every(c => c.length <= 100));
  assert.equal(normalizeReadingText('TANRI  س ب ح  övgü'), 'TANRI övgü');
});

test('article plan reads headings, inline formatting, and collapsed summaries; skips explicit foreign and UI nodes', () => {
  const source = elem('DIV', {}, elem('H1', {}, 'Başlık'),
    elem('DETAILS', {}, elem('SUMMARY', {}, 'Özet:'), elem('P', {}, 'Özetin metni')),
    elem('H2', {}, '1. Tefekkür'), elem('P', {}, 'Söz ', elem('STRONG', {}, 'doğru'), ' olmalı.'),
    elem('P', {}, 'Arapça'), elem('P', { lang: 'ar' }, 'وَإِذْ'),
    elem('P', {}, 'Reşat Halife’nin Yetkilendirilmiş İngilizce Çevirisi'), elem('P', { lang: 'en' }, 'English quotation'),
    elem('P', { lang: 'tr' }, 'Türkçe ayet anlamı.'), elem('BUTTON', {}, 'Button text'),
    elem('P', { hidden: '' }, 'Hidden text'), elem('H2', {}, '2. Sonuç'), elem('P', {}, 'Son söz.'));
  const tr = buildReadingPlan(source,'tr');
  const text = tr.chunks.map(c=>c.text).join(' ');
  assert.ok(text.includes('Söz doğru olmalı.'));
  assert.ok(text.includes('Özetin metni'));
  assert.ok(text.includes('Türkçe ayet anlamı.'));
  assert.ok(!/English quotation|Arapça|Button text|Hidden text|Yetkilendirilmiş İngilizce Çevirisi|وَإِذْ/u.test(text));
  assert.deepEqual(tr.sections.map(s=>s.label),['Başlangıç','1. Tefekkür','2. Sonuç']);
  assert.equal(tr.signature,buildReadingPlan(source,'tr').signature);
  assert.notEqual(tr.signature,buildReadingPlan(source,'en').signature);
});

test('voice candidates are language scoped and local voices rank first', () => {
  assert.deepEqual(matchingVoices([en,online,local],'tr'),[local,online]);
  assert.deepEqual(matchingVoices([en,online,local],'en'),[en]);
  assert.deepEqual(matchingVoices([en],'tr'),[]);
});

function fixture(opts = {}) {
  const requests = [], changes = [];
  let cancelled = 0, resumed = 0;
  const synth = { paused: false, speak: u=>requests.push(u), cancel:()=>{cancelled++}, resume:()=>{resumed++} };
  const reader = createReflectionReader({ synth, makeUtterance: text=>({text}), chunks: ['one','two','three'].map(text=>({text,section:0,block:null})), lang:'tr', getVoice:()=>local, getRate:()=>1.25, onChange: s=>changes.push(s), ...opts });
  return { reader, requests, changes, synth, cancelled:()=>cancelled, resumed:()=>resumed };
}

test('reads sequentially and finishes without creating a new request', () => {
  const f = fixture(); f.reader.play();
  assert.equal(f.requests[0].text,'one'); assert.equal(f.requests[0].rate,1.25); assert.equal(f.requests[0].voice,local);
  f.requests[0].onend(); assert.equal(f.requests[1].text,'two');
  f.requests[1].onend(); f.requests[2].onend();
  assert.deepEqual(f.reader.snapshot(),{status:'finished',index:3,total:3,error:''});
  assert.equal(f.requests.length,3);
  f.reader.play(); assert.equal(f.requests[3].text,'one'); f.reader.stop();
});

test('pause cancels current segment; stale completion cannot advance; resume repeats same segment', () => {
  const f = fixture(); f.reader.play(); f.requests[0].onend();
  const stale = f.requests[1]; f.reader.pause(); stale.onend(); stale.onerror({error:'canceled'});
  assert.equal(f.reader.snapshot().index,1); assert.equal(f.reader.snapshot().status,'paused');
  assert.equal(f.cancelled(),1); f.reader.play(); assert.equal(f.requests[2].text,'two');
  f.reader.seek(2); f.requests[2].onend(); assert.equal(f.reader.snapshot().index,2);
  f.reader.play(); assert.equal(f.requests[3].text,'three'); f.reader.stop();
  assert.equal(f.reader.snapshot().index,0);
});

test('missing voice and browser errors remain retryable without advancing', () => {
  const f = fixture({getVoice:()=>undefined}); f.reader.play();
  assert.equal(f.reader.snapshot().error,'voice-unavailable'); assert.equal(f.requests.length,0);
  const g = fixture(); g.reader.play(); g.requests[0].onerror({error:'network'});
  assert.equal(g.reader.snapshot().status,'error'); assert.equal(g.reader.snapshot().index,0);
  g.reader.play(); assert.equal(g.requests[1].text,'one'); g.reader.stop();
});

test('stalled speech times out, preserves position, and can be retried', async () => {
  const f = fixture({timeoutMs:15}); f.reader.play();
  await new Promise(r=>setTimeout(r,45));
  assert.equal(f.reader.snapshot().error,'timeout'); assert.equal(f.reader.snapshot().index,0);
  f.reader.play(); assert.equal(f.requests.length,2); f.reader.stop();
});

test('both article templates mount the reader outside the Pagefind article body', async () => {
  for (const file of ['../pages/writings/[...slug].astro','../pages/tr/writings/[...slug].astro']) {
    const source = await readFile(new URL(file,import.meta.url),'utf8');
    assert.equal((source.match(/<ReflectionAudio\s/g)||[]).length,1);
    assert.ok(source.indexOf('<ReflectionAudio ') < source.indexOf('<div data-pagefind-body'));
    assert.ok(source.includes('<Content />'));
    assert.ok(source.includes('setupCopyProtection'));
  }
  const component = await readFile(new URL('../components/reflection-audio.astro',import.meta.url),'utf8');
  assert.ok(component.includes('data-pagefind-ignore'));
  const client = await readFile(new URL('../utils/reflection-audio-client.ts',import.meta.url),'utf8');
  assert.ok(client.includes("querySelector('.writing-prose')"));
  assert.ok(client.includes('online.checked = false'));
  assert.ok(!/fetch\(|https?:\/\//.test(client));
});
