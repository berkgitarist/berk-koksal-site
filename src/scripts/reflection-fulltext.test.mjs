import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { articlePath, fulltextOptions, isAllowedFulltextResult } from '../utils/reflection-fulltext.ts';
import { initReflectionFulltext } from '../utils/reflection-fulltext-client.ts';
import { collectReflectionHtml, writeReflectionIndex } from '../integrations/reflection-pagefind.mjs';
import { getLibraryMatches } from '../utils/reflection-library.ts';

const en = '/writings/a/', tr = '/tr/writings/a/';
test('Pagefind paths are canonical, language-scoped and local', () => {
  assert.equal(articlePath('/writings/a/index.html','en'),en);
  assert.equal(articlePath('/writings/a','en'),en);
  assert.equal(articlePath('/tr/writings/a/','tr'),tr);
  for (const url of ['/writings/','/writings/index.html','/tr/writings/a/','//evil.test/writings/a/','https://evil.test/writings/a/','/writings/a/?q=x','/writings/../a/','/writings/%2e%2e/a/','/writings/a/#title','/writings/%5Cevil','/writings/%ZZ']) assert.equal(articlePath(url,'en'),null,url);
});
test('filter options restrict candidates with OR and always include the language', () => {
  assert.equal(fulltextOptions('en',[],10),null);
  assert.deepEqual(fulltextOptions('en',[en],1),{filters:{reflection_language:'en'}});
  assert.deepEqual(fulltextOptions('en',[en,'/writings/b/',tr,en],10),{filters:{reflection_language:'en',reflection_path:{any:[en,'/writings/b/']}}});
  assert.equal(isAllowedFulltextResult(en,'en',new Set([en])),en);
  assert.equal(isAllowedFulltextResult('/writings/b/','en',new Set([en])),null);
  assert.equal(isAllowedFulltextResult(tr,'en',new Set([tr])),null);
});
test('full-text candidates inherit exact verse scope and topic filters from 2D', () => {
  const entries = [
    {href:tr, anchorId:'a', searchText:'adalet', topics:['justice'], primaryVerses:['49:12'], relatedVerses:[], verses:['49:12'],publishDate:'2026-12-20T00:00:00.000Z'},
    {href:'/tr/writings/b/', anchorId:'b', searchText:'adalet',topics:['justice'],primaryVerses:['49:1'],relatedVerses:['49:12'],verses:['49:1','49:12'],publishDate:'2026-12-20T00:00:00.000Z'},
  ];
  const matches = getLibraryMatches(entries,'49:12',['justice'],'tr',{scope:'primary'});
  assert.deepEqual(fulltextOptions('tr',matches.map(x=>x.href),entries.length),{filters:{reflection_language:'tr',reflection_path:{any:[tr]}}});
});
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'reflection-index-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const html = (lang, path) => `<html lang="${lang}"><body><nav>not indexed</nav><h1 data-pagefind-meta="title">Title</h1><div data-pagefind-body data-reflection-path="${path}" data-pagefind-filter="reflection_path[data-reflection-path], reflection_language[data-reflection-language]">Search this text.</div></body></html>`;
  for (const [path, content] of [['writings/a',html('en',en)],['tr/writings/a',html('tr',tr)],['writings','archive'],['tr/writings','archive'],['writings/page/2','archive page'],['albums/a',html('en','/albums/a/')]]) {
    await mkdir(join(dir,path),{recursive:true}); await writeFile(join(dir,path,'index.html'),content);
  }
  return dir;
}
test('index collector includes article HTML only, never home, archive or album pages',async t=>{
  const dir=await fixture(t); const pages=await collectReflectionHtml(dir);
  assert.deepEqual(pages.map(p=>[p.language,p.url]),[['tr',tr],['en',en]]);
  assert.ok(pages.every(p=>p.content.includes('Search this text.')));
});
test('build integration writes the generated bundle and releases the Pagefind service',async t=>{
  const dir=await fixture(t); const added=[]; let closed=false,deleted=false;
  const api={createIndex:async()=>({index:{addHTMLFile:async page=>{added.push(page);return {file:{}};},writeFiles:async({outputPath})=>{await mkdir(outputPath,{recursive:true});await writeFile(join(outputPath,'pagefind.js'),'mock');await writeFile(join(outputPath,'pagefind-entry.json'),'{}');return {errors:[]};},deleteIndex:async()=>{deleted=true;}}}),close:async()=>{closed=true;}};
  const counts=await writeReflectionIndex(dir,api,{info(){}});
  assert.deepEqual(counts,{en:1,tr:1}); assert.deepEqual(added.map(p=>p.url),[tr,en]); assert.ok(closed&&deleted);
});
test('index build fails on errors rather than reporting a successful but incomplete index',async t=>{
  const dir=await fixture(t); let closed=false;
  const api={createIndex:async()=>({index:{addHTMLFile:async()=>({errors:['fake failure']}),deleteIndex:async()=>{}}}),close:async()=>{closed=true;}};
  await assert.rejects(writeReflectionIndex(dir,api,{info(){}}),/fake failure/); assert.equal(closed,true);
});

function domFixture() {
  const node=()=>({value:'',textContent:'',hidden:false,disabled:false,open:false,children:[],handlers:{},append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},addEventListener(type,fn){this.handlers[type]=fn;},fire(type){this.handlers[type]?.({preventDefault(){}});},focus(){}});
  const nodes=Object.fromEntries(['panel','form','input','status','list','pages','prev','next','page','clear'].map(key=>[key,node()]));
  const document={createElement:node,createTextNode:text=>({textContent:text})};
  const root={ownerDocument:document,querySelector:s=>nodes[s.slice(15,-1)]??null};
  return {nodes,root};
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
test('full-text UI lazy-loads, paginates, rejects stale results, restores URL and clears',async()=>{
  const original={window:globalThis.window,history:globalThis.history};
  const loc={href:'https://example.test/writings/'};
  globalThis.window={location:loc};globalThis.history={state:null,replaceState(_s,_t,url){loc.href=String(url);}};
  const {nodes,root}=domFixture();
  const entries=Array.from({length:10},(_,i)=>({href:`/writings/a${i}/`}));
  let loads=0,hydrated=0; const calls=[];const stale=deferred();
  const hits=entries.map(({href},i)=>({id:`en_${i}`,data:async()=>{hydrated++;return {url:href,meta:{title:`Article ${i}`}};}}));
  const engine={search:async(q,options)=>{calls.push({q,options});if(q==='old')return stale.promise;if(q==='single')return {results:[hits[0]]};return {results:hits};}};
  try {
    const controller=initReflectionFulltext(root,'en',10,async()=>{loads++;return engine;});assert.ok(controller);
    controller.updateCandidates(entries);assert.equal(loads,0);
    nodes.input.value='music';nodes.form.fire('submit');await tick();
    assert.equal(hydrated,8);assert.equal(nodes.list.children.length,8);assert.equal(nodes.pages.hidden,false);assert.equal(new URL(loc.href).searchParams.get('text'),'music');
    nodes.next.fire('click');await tick();assert.equal(hydrated,10);assert.equal(nodes.list.children.length,2);assert.equal(nodes.next.disabled,true);
    nodes.input.value='old';nodes.form.fire('submit');await tick();
    nodes.input.value='single';nodes.form.fire('submit');await tick();assert.equal(nodes.list.children.length,1);
    stale.resolve({results:hits});await tick();assert.equal(nodes.list.children.length,1);
    controller.updateCandidates([entries[0]]);await tick();assert.deepEqual(calls.at(-1).options.filters.reflection_path,{any:[entries[0].href]});
    controller.updateCandidates([]);await tick();assert.equal(nodes.list.children.length,0);assert.match(nodes.status.textContent,/No full-text results/);
    controller.clear();assert.equal(new URL(loc.href).searchParams.has('text'),false);
    loc.href='https://example.test/writings/?text=single';controller.restore();controller.updateCandidates(entries);await tick();assert.equal(nodes.panel.open,true);assert.equal(nodes.list.children.length,1);
  } finally {for(const [k,v] of Object.entries(original)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}}
});
