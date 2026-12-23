import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getLibraryMatches, makeLibrarySearchItem, normalizeLibraryText } from '../utils/reflection-library.ts';

const items = [
  { anchorId: 'a', searchText: 'giybet neden yasak mahremiyet adalet', topics: ['justice','privacy'], verses: ['49:12', '4:135'], primaryVerses:['49:12'], relatedVerses:['4:135'], publishDate:'2026-12-20T00:00:00.000Z', href:'/tr/writings/a/' },
  { anchorId: 'b', searchText: 'adalet ve teyit', topics: ['justice','knowledge'], verses: ['49:1'], primaryVerses:[], relatedVerses:['49:1'], publishDate:'2026-11-01T00:00:00.000Z', href:'/tr/writings/b/' },
  { anchorId: 'c', searchText: 'sukur ve merhamet', topics: ['mercy','gratitude'], verses: ['6:12'], primaryVerses:['6:12'], relatedVerses:[], publishDate:'2025-10-01T00:00:00.000Z', href:'/tr/writings/c/' },
];
const ids = (q = '', topics = []) => getLibraryMatches(items, q, topics, 'tr').map((item) => item.anchorId);

test('Turkish and accented text normalization', () => {
  assert.equal(normalizeLibraryText('GİYBET, ŞÜKÜR, IŞIK, ÇAĞ', 'tr'), 'giybet sukur isik cag');
  assert.deepEqual(ids('Gıybet'), ['a']);
  assert.deepEqual(ids('SUKUR'), ['c']);
});
test('empty filters show all items in original order', () => assert.deepEqual(ids(), ['a','b','c']));
test('multiple search words and multiple topics use AND', () => {
  assert.deepEqual(ids('adalet teyit'), ['b']);
  assert.deepEqual(ids('', ['justice','privacy']), ['a']);
  assert.deepEqual(ids('teyit', ['justice','privacy']), []);
});
test('verse queries are exact and accept whitespace', () => {
  assert.deepEqual(ids('49:1'), ['b']);
  assert.deepEqual(ids('49:12'), ['a']);
  assert.deepEqual(ids('49 : 12'), ['a']);
  assert.deepEqual(ids('49:12 adalet'), ['a']);
  assert.deepEqual(ids('49:1 giybet'), []);
  assert.deepEqual(ids('49:12,4:135'), ['a']);
  assert.deepEqual(ids('49:120'), []);
  assert.deepEqual(ids('115:1'), []);
});
test('combined search and topics, and no results', () => {
  assert.deepEqual(ids('49:12', ['privacy']), ['a']);
  assert.deepEqual(ids('49:12', ['mercy']), []);
  assert.deepEqual(ids('unlikely-unknown-word'), []);
});
test('index includes localized topic labels, exact verses and no article body', () => {
  const item = makeLibrarySearchItem({ title: 'Truth', description: 'An example', category: 'Quran Reflections', tags: ['honesty'], language: 'en', topics: ['truthfulness'], primaryVerses: ['49:12'], relatedVerses: ['49:12','4:135'], body: 'not indexed', href:'/writings/test/', publishDate:'2026-12-20T00:00:00.000Z' }, 'test');
  assert.deepEqual(Object.keys(item).sort(), ['anchorId','href','primaryVerses','publishDate','relatedVerses','searchText','topics','verses']);
  assert.deepEqual(item.verses, ['49:12','4:135']);
  assert.deepEqual(getLibraryMatches([item], 'Testimony', [], 'en'), [item]);
  assert.deepEqual(getLibraryMatches([item], 'honesty', [], 'en'), [item]);
  assert.deepEqual(getLibraryMatches([item], 'not indexed', [], 'en'), []);
});

test('client filtering, navigation, reset and URL state on a lightweight DOM fixture', async () => {
  const { initReflectionLibrary } = await import('../utils/reflection-library-client.ts');
  const previous = Object.fromEntries(['window','history','requestAnimationFrame','cancelAnimationFrame'].map(key=>[key,globalThis[key]]));
  const make = (dataset = {}) => ({
    dataset, hidden: false, value: '', textContent: '', open: true, attributes: {}, events: {},
    querySelector() { return null; },
    setAttribute(key, value) { this.attributes[key] = value; },
    addEventListener(key, handler) { this.events[key] = handler; },
    focus() { this.focused = true; },
    fire(key) { this.events[key]?.({preventDefault(){}}); },
  });
  const input = make(), controls = make(), index = make(), empty = make(), count = make(), heading = make(), selected = make(), reset = make(), form = make(), details = make();
  index.textContent = JSON.stringify(items);
  const cards = items.map(i => make({libraryCard:i.anchorId}));
  const nav = items.map(i => make({libraryNav:i.anchorId}));
  const buttons = ['', 'justice', 'privacy', 'mercy'].map(topic=>make({libraryTopic:topic}));
  const root = make({lang:'tr', countLabel:'yazı', countSingular:'yazı', latestLabel:'Son Yazılar', resultsLabel:'Arama Sonuçları'});
  const single = {'[data-library-search]':input,'[data-library-controls]':controls,'[data-library-index]':index,'[data-library-heading]':heading,'[data-library-empty]':empty,'[data-library-selected]':selected,'[data-library-topics]':details,'[data-library-form]':form};
  const groups = {'[data-library-card]':cards,'[data-library-nav]':nav,'[data-library-topic]':buttons,'[data-library-count]':[count],'[data-library-count-number]':[],'[data-library-reset]':[reset]};
  root.querySelector = key => single[key] ?? null;
  root.querySelectorAll = key => groups[key] ?? [];
  const windowEvents = {};
  const location = {href:'https://example.test/tr/writings/?q=49%3A12'};
  globalThis.window = {location,matchMedia:()=>({matches:false}),addEventListener:(k,f)=>{windowEvents[k]=f;}};
  globalThis.history = {state:null,replaceState:(_s,_t,url)=>{location.href=String(url);}};
  let cb;
  globalThis.requestAnimationFrame = fn => { cb=fn; return 1; };
  globalThis.cancelAnimationFrame = () => { cb=undefined; };
  const visible = () => cards.filter(x=>!x.hidden).map(x=>x.dataset.libraryCard);
  try {
    initReflectionLibrary(root);
    assert.equal(controls.hidden,false);
    assert.deepEqual(visible(),['a']);
    assert.equal(count.textContent,'1 yazı');
    assert.deepEqual(nav.filter(x=>!x.hidden).map(x=>x.dataset.libraryNav),['a']);
    reset.fire('click'); assert.deepEqual(visible(),['a','b','c']); assert.equal(input.focused,true);
    buttons[1].fire('click'); buttons[2].fire('click'); assert.deepEqual(visible(),['a']);
    assert.equal(buttons[1].attributes['aria-pressed'],'true');
    assert.deepEqual(new URL(location.href).searchParams.getAll('topic'),['justice','privacy']);
    input.value='no-match'; input.fire('input'); cb(); assert.deepEqual(visible(),[]); assert.equal(empty.hidden,false);
    location.href='https://example.test/tr/writings/?q=49%3A1'; windowEvents.popstate(); assert.deepEqual(visible(),['b']);
    assert.equal(empty.hidden,true);
  } finally {
    for(const [key,value] of Object.entries(previous)) { if(value===undefined) delete globalThis[key]; else globalThis[key]=value; }
  }
});
