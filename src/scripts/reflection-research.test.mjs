import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REFLECTION_SURAHS, findSurahByName } from '../utils/reflection-surahs.ts';
import { SURAH_VERSE_COUNTS } from '../utils/reflection-metadata.ts';
import { getLibraryMatches, getMatchingReferences, parseResearchQuery, getReferenceCounts, getArchivePeriods, chooseRandomReflection } from '../utils/reflection-library.ts';

const item = (id, primary, related, date, topics = [], searchText = '') => ({
  anchorId:id, searchText, topics, primaryVerses:primary, relatedVerses:related, verses:[...new Set([...primary,...related])],
  publishDate:`${date}T00:00:00.000Z`, href:`/tr/writings/${id}/`,
});
const items = [
  item('a',['49:12'],['4:135','17:23'],'2026-12-20',['justice','privacy'],'giybet'),
  item('b',['5:48'],['49:1','49:12','17:24'],'2026-11-01',['justice'],'adalet'),
  item('c',['17:25'],['17:23','17:24'],'2026-10-01',['ethics'],'sorumluluk'),
  item('d',[],[],'2025-01-01',['humanity'],'insan'),
];
const ids = (q='', filters={}, topics=[], lang='tr') => getLibraryMatches(items,q,topics,lang,filters).map(x=>x.anchorId);

test('all 114 surah labels and bounds match existing numbering', () => {
  assert.equal(REFLECTION_SURAHS.length,114);
  assert.deepEqual(REFLECTION_SURAHS.map(x=>x.verseCount), [...SURAH_VERSE_COUNTS]);
  assert.equal(REFLECTION_SURAHS[48].tr,'Hucurât');
  assert.equal(REFLECTION_SURAHS[78].en,"An-Nazi'at");
  assert.equal(REFLECTION_SURAHS.at(-1).number,114);
  assert.equal(findSurahByName('Al Hujurat','en'),49);
  assert.equal(findSurahByName('HUCURAT','tr'),49);
  assert.equal(findSurahByName('Gafir','tr'),40);
});
test('surah and verse selection is exact and scope aware', () => {
  assert.deepEqual(ids('',{surah:49}),['a','b']);
  assert.deepEqual(ids('',{surah:49,scope:'primary'}),['a']);
  assert.deepEqual(ids('',{surah:49,scope:'related'}),['b']);
  assert.deepEqual(ids('',{surah:49,verse:'49:1'}),['b']);
  assert.deepEqual(ids('',{surah:49,verse:'49:12',scope:'primary'}),['a']);
  assert.deepEqual(ids('',{surah:49,verse:'5:48'}),[]);
  assert.deepEqual(ids('',{surah:115}),[]);
});
test('range and multiple reference groups use exact set semantics', () => {
  assert.deepEqual(ids('17:23-24'),['a','b','c']);
  assert.deepEqual(ids('17:23–24 49:12'),['a','b']);
  assert.deepEqual(ids('17:23-17:24',{scope:'primary'}),[]);
  assert.deepEqual(ids('17:23,17:24'),['c']);
  assert.deepEqual(ids('49:12-13'),['a','b']);
  assert.deepEqual(ids('٤٩:١٢'),['a','b']);
  for (const q of ['49:12-1','49:12-19','17:23-18:24','115:1','49:0']) {
    assert.equal(parseResearchQuery(q,'tr').invalid,true,q);
    assert.deepEqual(ids(q),[]);
  }
});
test('explicit surah name and number search, bare name keeps word matching', () => {
  assert.deepEqual(ids('sure Hucurat'),['a','b']);
  assert.deepEqual(ids('surah Al-Hujurat',{scope:'primary'},[],'en'),['a']);
  assert.deepEqual(ids('sure 49'),['a','b']);
  assert.deepEqual(ids('sure unknown'),[]);
  assert.deepEqual(ids('insan'),['d']);
  assert.equal(parseResearchQuery('sure of the truth','en').invalid,false);
});
test('matching badges report the actual matching reference and its scope', () => {
  const q = parseResearchQuery('49:12','tr');
  assert.deepEqual(getMatchingReferences(items[0],q),{primary:['49:12'],related:[]});
  assert.deepEqual(getMatchingReferences(items[1],q),{primary:[],related:['49:12']});
  assert.deepEqual(getMatchingReferences(items[1],q,{scope:'primary'}),{primary:[],related:[]});
  assert.deepEqual(getMatchingReferences(items[1],parseResearchQuery('17:23-24','tr')),{primary:[],related:['17:24']});
});
test('archive counts count articles not repeated verses; dates and sort combine with filters', () => {
  assert.equal(getReferenceCounts(items).surahs.get(49),2);
  assert.equal(getReferenceCounts(items).verses.get('49:12'),2);
  assert.equal(getReferenceCounts(items,'primary').verses.get('49:12'),1);
  assert.equal(getReferenceCounts(items,'related').verses.get('49:12'),1);
  assert.deepEqual(getArchivePeriods(items),[['2026',3],['2026-12',1],['2026-11',1],['2026-10',1],['2025',1],['2025-01',1]]);
  assert.deepEqual(ids('',{period:'2026',sort:'oldest'},['justice']),['b','a']);
  assert.deepEqual(ids('49:12',{period:'2026-12'}),['a']);
  assert.deepEqual(ids('',{period:'2026-99'}),[]);
  assert.deepEqual(ids('',{sort:'oldest'}),['d','c','b','a']);
});
test('random reflection is restricted to the current result set', () => {
  const result=getLibraryMatches(items,'49:12',[],'tr',{scope:'related'});
  assert.equal(chooseRandomReflection(result,()=>0.99).anchorId,'b');
  assert.equal(chooseRandomReflection([],()=>0),undefined);
});

test('advanced controls restore URL state, filter, reorder, reset and open random result on DOM fixture', async () => {
  const { initReflectionLibrary } = await import('../utils/reflection-library-client.ts');
  const keys=['window','history','requestAnimationFrame','cancelAnimationFrame'];
  const previous=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));
  const make = (dataset={}) => ({dataset,value:'',textContent:'',hidden:false,disabled:false,open:false,events:{},options:[],children:[],attributes:{},
    querySelector(){return null;},querySelectorAll(){return [];},
    setAttribute(k,v){this.attributes[k]=v;},addEventListener(k,fn){this.events[k]=fn;},
    fire(k){this.events[k]?.({preventDefault(){}});}, focus(){this.focused=true;},
    replaceChildren(...nodes){this.options=nodes;}, appendChild(node){this.children=this.children.filter(x=>x!==node);this.children.push(node);node.parentElement=this;},
  });
  const input=make(), controls=make(), index=make(), scope=make(), surah=make(), verse=make({allLabel:'All verses',disabledLabel:'Choose surah'}), period=make(), sort=make(), details=make(), random=make(), reset=make(), empty=make(), error=make(), count=make(), researchCount=make();
  index.textContent=JSON.stringify(items);
  const chapter=make({surahLabel:'49. Hucurat'});chapter.value='49';surah.options=[chapter];
  verse.ownerDocument={createElement:()=>make()};
  const feed=make(), menu=make();
  const cards=items.map(x=>{
    const card=make({libraryCard:x.anchorId}), badge=make(), primary=make({label:'Primary'}), related=make({label:'Related'});
    badge.querySelector=k=>k==='[data-library-match-primary]'?primary:related;
    card.querySelector=k=>k==='[data-library-match]'?badge:null;
    card.badge=badge;card.primary=primary;card.related=related;feed.appendChild(card);return card;
  });
  const nav=items.map(x=>{const row=make({libraryNav:x.anchorId});menu.appendChild(row);return row;});
  const root=make({lang:'tr',countLabel:'yazı',countSingular:'yazı'});
  const selectors={'[data-library-search]':input,'[data-library-controls]':controls,'[data-library-index]':index,'[data-library-scope]':scope,'[data-library-surah]':surah,'[data-library-verse]':verse,'[data-library-period]':period,'[data-library-sort]':sort,'[data-library-research]':details,'[data-library-random]':random,'[data-library-empty]':empty,'[data-library-query-error]':error,'[data-library-research-count]':researchCount};
  const groups={'[data-library-card]':cards,'[data-library-nav]':nav,'[data-library-reset]':[reset],'[data-library-count]':[count]};
  root.querySelector=k=>selectors[k]??null;root.querySelectorAll=k=>groups[k]??[];
  const loc={href:'https://example.test/tr/writings/?surah=49&verse=49%3A12&scope=primary',assign(href){this.assigned=href;}};
  const windowEvents={};
  globalThis.window={location:loc,matchMedia:()=>({matches:false}),addEventListener:(k,fn)=>{windowEvents[k]=fn;}};
  globalThis.history={state:null,replaceState:(_s,_t,url)=>{loc.href=String(url);}};
  let frame;globalThis.requestAnimationFrame=fn=>{frame=fn;return 1;};globalThis.cancelAnimationFrame=()=>{frame=undefined;};
  const visible=()=>feed.children.filter(x=>!x.hidden).map(x=>x.dataset.libraryCard);
  try {
    initReflectionLibrary(root);
    assert.equal(details.open,true);assert.equal(verse.disabled,false);assert.equal(verse.options.length,19);
    assert.deepEqual(visible(),['a']);assert.equal(cards[0].primary.textContent,'Primary: 49:12');assert.equal(cards[0].related.hidden,true);
    assert.equal(chapter.textContent,'49. Hucurat (1)');
    scope.value='related';scope.fire('change');assert.deepEqual(visible(),['b']);assert.equal(cards[1].related.textContent,'Related: 49:12');
    assert.equal(new URL(loc.href).searchParams.get('scope'),'related');
    random.fire('click');assert.equal(loc.assigned,'/tr/writings/b/');
    period.value='2026-12';period.fire('change');assert.deepEqual(visible(),[]);assert.equal(random.disabled,true);
    reset.fire('click');assert.deepEqual(visible(),['a','b','c','d']);assert.equal(verse.disabled,true);assert.equal(new URL(loc.href).search,'');
    sort.value='oldest';sort.fire('change');assert.deepEqual(visible(),['d','c','b','a']);assert.deepEqual(menu.children.map(x=>x.dataset.libraryNav),['d','c','b','a']);
    input.value='49:99';input.fire('input');frame();assert.equal(error.hidden,false);assert.deepEqual(visible(),[]);
    loc.href='https://example.test/tr/writings/?q=49%3A1';windowEvents.popstate();assert.deepEqual(visible(),['b']);assert.equal(error.hidden,true);
    assert.equal(sort.value,'newest');assert.deepEqual(feed.children.map(x=>x.dataset.libraryCard),['a','b','c','d']);
    surah.value='49';surah.fire('change');verse.value='49:12';verse.fire('change');assert.deepEqual(visible(),['b']);
    surah.value='17';surah.fire('change');assert.equal(verse.value,'');assert.equal(verse.options.length,112);
    reset.fire('click');assert.equal(random.disabled,false);assert.equal(researchCount.hidden,true);
  } finally {for(const [key,value] of Object.entries(previous)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});
