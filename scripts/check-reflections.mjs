#!/usr/bin/env node
/** Read-only preflight for Berk Koksal's bilingual Astro reflection library.
 * Node >= 18. No extra npm dependencies. No article, asset or config writes.
 * Run from project root: node scripts/check-reflections.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOPICS = new Set('monotheism submission remembrance knowledge justice mercy repentance gratitude ethics humanity creation hereafter paradise hell trials music guidance technology privacy truthfulness'.split(' '));
const VERSES = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
const validVerse = v => { const m = /^([1-9]\d{0,2}):([1-9]\d{0,2})$/.exec(v); return !!m && +m[1] <= 114 && +m[2] <= VERSES[+m[1]-1]; };
const posix = s => s.split(path.sep).join('/');
const hash = s => createHash('sha256').update(s).digest('hex');
const entity = s => s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|rsquo|lsquo|rdquo|ldquo|ndash|mdash);/gi, (all,k) => {
  if (k[0]==='#') { const n=k[1].toLowerCase()==='x'?parseInt(k.slice(2),16):Number(k.slice(1)); return n>0 && n<=0x10ffff ? String.fromCodePoint(n) : all; }
  return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',ndash:'–',mdash:'—'})[k.toLowerCase()] ?? all;
});
const plain = s => entity(s.replace(/<!--[\s\S]*?-->/g,' ').replace(/<[^>]+>/g,' ').replace(/https?:\/\/[^\s<>)]+/g,' ')).replace(/\s+/g,' ').trim();
const norm = s => plain(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const stripCode = s => s.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm,'').replace(/<!--[\s\S]*?-->/g,'').replace(/`[^`\n]+`/g,'');

// We deliberately read only the flat frontmatter fields used by this site.
// Unrecognized YAML syntax in an audited field is an error, never guessed.
function scalar(raw) {
  const s=raw.trim();
  if (s.startsWith('"')) {
    const m=/^"(?:[^"\\]|\\.)*"/.exec(s);
    if (!m || !/^(?:\s+#.*|\s*)$/.test(s.slice(m[0].length))) throw Error(`Geçersiz çift tırnak: ${s}`);
    return JSON.parse(m[0]);
  }
  if (s.startsWith("'")) {
    const m=/^'(?:[^']|'')*'/.exec(s);
    if (!m || !/^(?:\s+#.*|\s*)$/.test(s.slice(m[0].length))) throw Error(`Geçersiz tek tırnak: ${s}`);
    return m[0].slice(1,-1).replace(/''/g,"'");
  }
  const v=s.replace(/\s+#.*$/,'').trim();
  if (/^[&*!|>{}\[\]]/.test(v)) throw Error(`Desteklenmeyen YAML gösterimi: ${v}`);
  return v;
}
function arrayField(raw, continuation) {
  const value=raw.trim();
  if (value.startsWith('[')) {
    // Values in audited lists are simple identifiers or surah:verse references.
    const m=/^\[([^\]]*)\](?:\s+#.*)?\s*$/.exec(value);
    if (!m) throw Error(`Geçersiz liste: ${value}`);
    return m[1].trim()?m[1].split(',').map(scalar):[];
  }
  if (value && !value.startsWith('#')) throw Error(`Liste bekleniyor: ${value}`);
  return continuation.filter(l=>l.trim() && !l.trim().startsWith('#')).map(l=>{
    const m=/^\s+-\s+(.+)$/.exec(l); if (!m) throw Error(`Desteklenmeyen liste satırı: ${l}`); return scalar(m[1]);
  });
}
export function readArticle(raw) {
  const text=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const fm=/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!fm) throw Error('YAML başlık alanı (---) bulunamadı.');
  const fields=new Map(); let current;
  for (const line of fm[1].split('\n')) {
    const m=/^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line);
    if(m){ if(fields.has(m[1])) throw Error(`Tekrarlanan metadata anahtarı: ${m[1]}`); current={value:m[2],continuation:[]};fields.set(m[1],current); }
    else if(current) current.continuation.push(line);
    else if(line.trim()&&!line.trim().startsWith('#')) throw Error(`Desteklenmeyen YAML satırı: ${line}`);
  }
  const data={};
  for (const k of ['language','reflectionId','draft','image','publishDate']) if(fields.has(k)) {
    const f=fields.get(k);
    if(f.continuation.some(l=>l.trim()&&!l.trim().startsWith('#'))) throw Error(`${k}: beklenmeyen çok satırlı değer`);
    data[k]=scalar(f.value);
  }
  for(const k of ['primaryVerses','relatedVerses','topics']) if(fields.has(k)){const f=fields.get(k);data[k]=arrayField(f.value,f.continuation);}
  for(const k of ['title','description','category']) data[k]=fields.has(k) && !!(fields.get(k).value.trim() || fields.get(k).continuation.some(l=>l.trim()));
  if(data.draft!==undefined && !['true','false'].includes(data.draft)) throw Error('draft alanı true veya false olmalıdır.');
  data.draft=data.draft==='true';
  return {data,body:text.slice(fm[0].length)};
}

function walk(dir) {
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(dir,x.name)):x.isFile()?[path.join(dir,x.name)]:[]);
}
function attr(tag,name) {
  const m=new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,'i').exec(tag);
  return m ? entity(m[1]??m[2]??m[3]) : null;
}
function summaryTitle(s){return /^(özet|summary)(?:\b|\s|:|—|–|-|$)/iu.test(plain(s));}
function summaries(body) {
  const result=[], stack=[]; const s=stripCode(body);
  for (const m of s.matchAll(/<\/?details\b[^>]*>/gi)) {
    if(/^<\//.test(m[0])){
      const open=stack.pop(); if(!open) continue;
      const content=s.slice(open.end,m.index); const label=/<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/i.exec(content);
      if(label && summaryTitle(label[1])) result.push({type:'details',label:plain(label[1]),raw:content.slice(label.index+label[0].length),tag:open.tag,closed:true});
      else if(!label && /\barticle-summary\b/.test(attr(open.tag,'class')??'')) result.push({type:'details',label:'',raw:content,tag:open.tag,closed:true});
    } else stack.push({end:m.index+m[0].length,tag:m[0]});
  }
  for(const open of stack){const content=s.slice(open.end), label=/<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/i.exec(content);if((label&&summaryTitle(label[1]))||/\barticle-summary\b/.test(attr(open.tag,'class')??''))result.push({type:'details',label:label?plain(label[1]):'',raw:content,tag:open.tag,closed:false});}
  // Legacy Markdown heading. Do not count HTML summary labels as Markdown headings.
  for(const m of s.matchAll(/^ {0,3}#{1,6}\s+(?:\*\*)?(Özet|Summary)(?:\*\*)?\s*[:：]?\s*$/gim)) {
    const rest=s.slice(m.index+m[0].length);
    // A legacy H2 immediately introducing the same accordion is not a second summary.
    if(/^\s*<details\b[^>]*>\s*<summary\b[^>]*>\s*(?:<strong>)?\s*(?:Özet|Summary)(?:\b|:|\s|<)/iu.test(rest))continue;
    const end=rest.search(/^ {0,3}#{1,2}\s+\S/m);result.push({type:'heading',label:m[1],raw:end<0?rest:rest.slice(0,end),closed:true});
  }
  return result;
}
const VOID=new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
function markupError(raw){
  const stack=[];
  for(const m of raw.matchAll(/<(\/?)([a-z][\w:-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*?>/gi)){
    const name=m[2].toLowerCase();if(VOID.has(name)||/\/\s*>$/.test(m[0]))continue;
    if(m[1]){if(stack.at(-1)!==name)return `</${name}> kapanışı beklenen <${stack.at(-1)??'yok'}> ile eşleşmiyor`;stack.pop();}else stack.push(name);
  }
  return stack.length?`Kapanmamış etiket: <${stack.at(-1)}>`:null;
}
function references(raw){
  const refs=new Set();
  for(const m of plain(raw).matchAll(/\b([1-9]\d{0,2}):([1-9]\d{0,2})(?:\s*[-–—]\s*([1-9]\d{0,2}))?\b/g)){
    const a=+m[2],b=m[3]?+m[3]:a;
    if(b>=a&&b-a<=286){for(let v=a;v<=b;v++)refs.add(`${m[1]}:${v}`);}else refs.add(`${m[1]}:${a}`);
  }
  return refs;
}
function helperQuotes(raw){
  const out=[];
  for(const m of raw.matchAll(/<p\b([^>]*)>\s*<strong>\s*(\d+:\d+)\s*<\/strong>\s*[—–-]\s*([\s\S]*?)<\/p>/gi)){
    out.push({ref:m[2],text:norm(m[3]),lang:attr(m[1],'lang')??attr(m[1],'data-language')});
  }
  for(const m of raw.matchAll(/^\s*>?\s*\*\*(\d+:\d+)\*\*\s*[—–-]\s*(.+)$/gm))out.push({ref:m[1],text:norm(m[2]),lang:null});
  return out.filter(q=>q.text.split(' ').length>=5);
}
const EN=new Set('the of and to in is are that this with for from not as you your we our they their have has but what when which who can will shall be by it on all one only these those about because must should would'.split(' '));
const TR=new Set('ve bir bu da de ile için olan olarak değil daha çok ama ancak gibi ise her ne nasıl neden mı mi mu mü olanların olanı insan tanrı tanrıya tanrının kendi bizim sizin biz siz onlar onların kendini şunu bunu şu o ben sen kadar sonra önce üzerine göre diye vardır yoktur eder etmek etmekte yalnızca sadece hem'.split(' '));
function likelyLanguage(text){
  const words=norm(text).match(/[\p{L}]+/gu)??[];let en=0,tr=0;for(const w of words){if(EN.has(w))en++;if(TR.has(w))tr++;}
  if(en>=8 && en>tr*5 && en/Math.max(1,words.length)>.1)return 'en';
  if(tr>=8 && tr>en*5 && tr/Math.max(1,words.length)>.08)return 'tr';
  return null;
}
function links(body){
  const s=stripCode(body), out=[];
  // The archive uses inline Markdown and HTML. Also support reference definitions,
  // and single-level balanced parentheses in inline Markdown destinations.
  const re=/(!?)\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|((?:[^\s()]+|\([^()\n]*\))+))(?:\s+["'][^\n]*?["'])?\s*\)/g;
  for(const m of s.matchAll(re))out.push({url:m[2]??m[3],asset:m[1]==='!',line:s.slice(0,m.index).split('\n').length});
  for(const m of s.matchAll(/<(img|source|a|audio|video)\b(?:"[^"]*"|'[^']*'|[^'">])*?>/gi)){
    const tag=m[1].toLowerCase(); const u=attr(m[0],tag==='a'?'href':'src');if(u)out.push({url:u,asset:tag!=='a',line:s.slice(0,m.index).split('\n').length});
    if(tag==='img'||tag==='source'){const ss=attr(m[0],'srcset');if(ss&&!ss.startsWith('data:'))for(const x of ss.split(',')){const u=x.trim().split(/\s+/)[0];if(u)out.push({url:u,asset:true,line:s.slice(0,m.index).split('\n').length});}}
    if(tag==='video'){const u=attr(m[0],'poster');if(u)out.push({url:u,asset:true,line:s.slice(0,m.index).split('\n').length});}
  }
  for(const m of s.matchAll(/^ {0,3}\[[^\]\n]+\]:\s*(?:<([^>\n]+)>|(\S+))/gm))out.push({url:m[1]??m[2],asset:false,line:s.slice(0,m.index).split('\n').length});
  return out;
}
// Always check exact case, even on Windows: production is commonly Linux.
function exactFile(root,target,cache){
  const rel=path.relative(root,target); if(rel.startsWith('..'+path.sep)||rel==='..'||path.isAbsolute(rel))return {ok:false,reason:'Proje dışı yol'};
  let current=root;
  for(const part of rel.split(path.sep).filter(Boolean)){
    if(!cache.has(current)){try{cache.set(current,fs.readdirSync(current));}catch{cache.set(current,[]);}}
    const entries=cache.get(current);if(!entries.includes(part)){const other=entries.find(x=>x.toLowerCase()===part.toLowerCase());return {ok:false,reason:other?`Büyük/küçük harf uyuşmazlığı: ${part} → ${other}`:'Dosya bulunamadı'};}
    current=path.join(current,part);
  }
  try{return fs.statSync(current).isFile()?{ok:true}:{ok:false,reason:'Dosya değil'};}catch{return {ok:false,reason:'Dosya bulunamadı'};}
}

export function audit(root=process.cwd(),{assets=true}={}){
  root=path.resolve(root);const dir=path.join(root,'src/content/writings'),pub=path.join(root,'public');
  const issues=[], articles=[], files=walk(dir).filter(f=>/\.mdx?$/i.test(f)).sort(), groups=new Map(), bodies=new Map(), caseCache=new Map();
  const add=(severity,code,file,message)=>issues.push({severity,code,file,message});
  if(!files.length)add('error','EMPTY_ARCHIVE','src/content/writings','Makale bulunamadı.');
  const canAssets=assets&&fs.existsSync(pub);
  if(assets&&!canAssets)add('error','PUBLIC_MISSING','public','Public klasörü bulunamadı; görseller denetlenemedi.');
  let skippedExternal=0,skippedFragments=0,skippedOtherRoutes=0,checkedAssets=0,checkedLocalLinks=0;
  const assetPaths=new Set(), missingAssets=new Set();
  for(const file of files){
    const name=posix(path.relative(root,file));let entry;try{entry=readArticle(fs.readFileSync(file,'utf8'));}catch(e){add('error','FRONTMATTER',name,e.message);continue;}
    const {data:d,body}=entry;const a={file,name,data:d,body};articles.push(a);
    if(d.draft)continue;
    for(const k of ['title','description','category','publishDate']) if(!d[k])add('error','METADATA_REQUIRED',name,`${k} eksik.`);
    if(d.publishDate&&Number.isNaN(Date.parse(d.publishDate)))add('error','DATE_INVALID',name,`Geçersiz yayın tarihi: ${d.publishDate}`);
    if(!['tr','en'].includes(d.language))add('error','LANGUAGE_INVALID',name,`language: ${d.language??'eksik'}`);
    const suffix=/[-_](tr|en)\.mdx?$/i.exec(file)?.[1]?.toLowerCase();if(suffix&&suffix!==d.language)add('error','LANGUAGE_FILENAME',name,`Dosya adı ${suffix.toUpperCase()}, metadata ${String(d.language).toUpperCase()}.`);
    if(!d.reflectionId||!ID.test(d.reflectionId))add('error','ID_INVALID',name,'reflectionId eksik veya biçimi geçersiz (küçük harf, sayı, tire).');else{const g=groups.get(d.reflectionId)??[];g.push(a);groups.set(d.reflectionId,g);}
    if(!body.trim())add('error','BODY_EMPTY',name,'Makale metni boş.');
    else {const key=hash(body.replace(/\s+/g,' ').trim());const same=bodies.get(key)??[];same.push(a);bodies.set(key,same);}
    const narrative=stripCode(body).replace(/<details\b[\s\S]*?<\/details>/gi,' ').replace(/^\s*>.*$/gm,' ');const guessed=likelyLanguage(narrative);
    if(guessed&&['tr','en'].includes(d.language)&&guessed!==d.language)add('warning','LANGUAGE_SUSPECT',name,`Metin ${guessed.toUpperCase()} ağırlıklı görünüyor; language=${d.language}. Elle teyit et.`);
    // Verse citations can intentionally recur in multiple sections. Exclude
    // only explicitly marked, valid Quran verse blockquotes from repetition
    // analysis; leave the prose, original article and all other checks intact.
    const proseForRepetition=narrative.replace(/(<blockquote\b[^>]*>)[\s\S]*?<\/blockquote\s*>/gi,
      (block,tag)=>validVerse(attr(tag,'data-verse')??'')?'\n\n':block);
    const longParagraphs=proseForRepetition.split(/\n\s*\n/).map(norm).filter(p=>p.length>=160);
    const repeated=longParagraphs.length-new Set(longParagraphs).size;
    if(repeated>=4&&repeated>=longParagraphs.length*.15)add('warning','BODY_REPETITION',name,`${repeated} uzun paragraf tekrarlanıyor. Ana metni elle incele.`);
    for(const k of ['primaryVerses','relatedVerses','topics']){
      if(!Array.isArray(d[k])){add('warning','RESEARCH_METADATA',name,`${k} eksik; gelişmiş araştırma eksik çalışabilir.`);continue;}
      const bad=d[k].filter(x=>k==='topics'?!TOPICS.has(x):!validVerse(x));if(bad.length)add('error','RESEARCH_INVALID',name,`${k}: geçersiz değerler: ${bad.join(', ')}`);
      if(new Set(d[k]).size!==d[k].length)add('warning','RESEARCH_DUPLICATE',name,`${k}: tekrar eden değerler var.`);
    }
    const ss=summaries(body);a.summary=ss;
    if(!ss.length)add('warning','SUMMARY_MISSING',name,'Ayrı Özet / Summary bölümü yok.');
    if(ss.length>1)add('error','SUMMARY_DUPLICATE',name,`${ss.length} özet bölümü bulundu.`);
    for(const x of ss){
      if(x.type==='heading')add('warning','SUMMARY_NOT_COLLAPSIBLE',name,'Özet normal Markdown başlığı; açılır panel standardında değil.');
      else{
        if(!x.closed)add('error','SUMMARY_UNCLOSED',name,'Özet </details> etiketi eksik.');
        if(!x.label)add('error','SUMMARY_LABEL',name,'Özet <summary> başlığı eksik.');
        if(!/(?:^|\s)article-summary(?:\s|$)/.test(attr(x.tag,'class')??''))add('warning','SUMMARY_CLASS',name,'article-summary sınıfı eksik.');
        if(!/\bclass\s*=\s*["'][^"']*\barticle-summary__content\b/.test(x.raw))add('warning','SUMMARY_CONTENT_CLASS',name,'article-summary__content sınıfı eksik.');
        if(/\sopen(?:\s|=|>)/i.test(x.tag))add('warning','SUMMARY_DEFAULT_OPEN',name,'Özet varsayılan olarak açık.');
        const err=markupError(x.raw);if(err)add('error','SUMMARY_MARKUP',name,err);
        if(/^\s*(?:#{1,6}\s|>\s|\*\*\d+:\d+\*\*)/m.test(x.raw))add('warning','SUMMARY_MARKDOWN_IN_HTML',name,'HTML özetinde işlenmemiş Markdown olabilir.');
      }
      if(!plain(x.raw))add('error','SUMMARY_EMPTY',name,'Özet içeriği boş.');
      if((d.language==='tr'&&/^summary/i.test(x.label))||(d.language==='en'&&/^özet/iu.test(x.label)))add('error','SUMMARY_LABEL_LANGUAGE',name,'Özet başlığının dili makale ile uyuşmuyor.');
      const invalid=[...references(x.raw)].filter(v=>!validVerse(v));if(invalid.length)add('warning','SUMMARY_REFERENCE_INVALID',name,`Özette geçersiz görünen referans: ${invalid.join(', ')}`);
    }
  }
  const published=articles.filter(a=>!a.data.draft);
  let paired=0;
  for(const [id,g] of groups){
    const tr=g.filter(a=>a.data.language==='tr'),en=g.filter(a=>a.data.language==='en');
    if(g.length!==2||tr.length!==1||en.length!==1){add('error','PAIR_INVALID',g.map(a=>a.name).join(' | '),`${id}: ${tr.length} TR / ${en.length} EN; tam olarak birer dil sürümü olmalı.`);continue;}
    paired++;
    const [t,e]=[tr[0],en[0]];const ts=t.summary??[],es=e.summary??[];
    if((ts.length===0)!==(es.length===0))add('warning','SUMMARY_PAIR_MISSING',`${t.name} | ${e.name}`,'Özet yalnızca bir dilde var.');
    if(ts.length===1&&es.length===1){
      const a=references(ts[0].raw),b=references(es[0].raw),trOnly=[...a].filter(x=>!b.has(x)),enOnly=[...b].filter(x=>!a.has(x));
      if(trOnly.length||enOnly.length)add('warning','SUMMARY_REFERENCE_MISMATCH',`${t.name} | ${e.name}`,`Sadece TR: ${trOnly.join(', ')||'-'}; sadece EN: ${enOnly.join(', ')||'-'}`);
      const tq=helperQuotes(ts[0].raw),eq=helperQuotes(es[0].raw);const same=new Set(tq.filter(q=>!q.lang||q.lang==='tr').map(q=>q.ref+'|'+q.text));
      const suspect=eq.filter(q=>(!q.lang||q.lang==='en')&&(same.has(q.ref+'|'+q.text)||likelyLanguage(q.text)==='tr'));
      if(suspect.length)add('warning','SUMMARY_LANGUAGE_SUSPECT',e.name,`Türkçe kalmış olabilecek yardımcı ayetler (${suspect.length}): ${[...new Set(suspect.map(q=>q.ref))].join(', ')}. Açıkça Türkçe olarak etiketlenmiş çeviriler hariç tutuldu.`);
      const suspectTr=tq.filter(q=>(!q.lang||q.lang==='tr')&&likelyLanguage(q.text)==='en');if(suspectTr.length)add('warning','SUMMARY_LANGUAGE_SUSPECT',t.name,`İngilizce kalmış olabilecek yardımcı ayetler: ${[...new Set(suspectTr.map(q=>q.ref))].join(', ')}`);
    }
  }
  for(const g of bodies.values())if(g.length>1)add('error','BODY_DUPLICATE',g.map(a=>a.name).join(' | '),'Aynı makale metni birden fazla dosyada mevcut.');
  const routes=new Set(['/writings/','/tr/writings/']);
  for(const a of published){const slug=posix(path.relative(dir,a.file)).replace(/\.mdx?$/i,'').replace(/\/index$/i,'').toLowerCase();const r=`${a.data.language==='tr'?'/tr':''}/writings/${slug}/`;if(routes.has(r))add('error','ROUTE_DUPLICATE',a.name,`Aynı URL birden fazla makaleye ait: ${r}`);routes.add(r);}
  if(assets&&canAssets){
    for(const a of published){
      const records=links(a.body);if(a.data.image)records.unshift({url:a.data.image,asset:true,line:0});else add('warning','COVER_MISSING',a.name,'Kapak görseli metadata alanı eksik.');
      const seen=new Set();for(const record of records){
        let u=entity(record.url.trim());if(!u)continue;
        if(/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(u)){
          // Absolute URLs on this site are local references too. Do not fetch the network.
          if(/^javascript:/i.test(u)){add('error','LINK_UNSAFE',a.name,'javascript: bağlantısı bulundu.');continue;}
          let local=null;try{const v=new URL(u,'https://www.berkkoksal.com');if(['http:','https:'].includes(v.protocol)&&['berkkoksal.com','www.berkkoksal.com'].includes(v.hostname))local=v.pathname+v.search+v.hash;}catch{}
          if(local===null){skippedExternal++;continue;}u=local;
        }
        if(u.startsWith('#')){skippedFragments++;continue;}
        u=u.split(/[?#]/)[0];try{u=decodeURIComponent(u);}catch{add('warning','LINK_ENCODING',a.name,`Geçersiz URL kodlaması: ${u}`);continue;}
        if(!u)continue;
        const isAsset=record.asset||/\.(?:png|jpe?g|webp|gif|svg|avif|ico|bmp|pdf|mp3|wav|ogg|m4a|mp4|webm|zip|txt|woff2?)$/i.test(u)||u.startsWith('/images/');
        const linkKey=`${isAsset?'asset':'link'}:${u}`;if(seen.has(linkKey))continue;seen.add(linkKey);
        if(isAsset){
          const target=u.startsWith('/')?path.resolve(pub,'.'+u):path.resolve(path.dirname(a.file),u);const key=posix(path.relative(root,target));assetPaths.add(key);checkedAssets++;
          const status=exactFile(root,target,caseCache);if(!status.ok){missingAssets.add(key);add('error','ASSET_MISSING',a.name,`${u} — ${status.reason} (beklenen: ${key})`);}continue;
        }
        if(u==='/writings'||u==='/tr/writings'||u.startsWith('/writings/')||u.startsWith('/tr/writings/')){
          checkedLocalLinks++;const route=u.replace(/\/?$/,'/');
          if(!routes.has(route)){
            const alternate=route.startsWith('/tr/')?route.slice(3):'/tr'+route;
            if(routes.has(alternate))add('warning','ARTICLE_LINK_LANGUAGE_PATH',a.name,`${u} — bu dilde rota yok. Mevcut rota: ${alternate} (eski URL yönlendirmesi varsa elle teyit et).`);
            else add('error','ARTICLE_LINK_MISSING',a.name,`Makale bağlantısı arşiv rotalarında bulunamadı: ${u}`);
          }
        }
        else if(u.startsWith('/research/')){checkedLocalLinks++;const st=exactFile(root,path.resolve(pub,'.'+u),caseCache);if(!st.ok)add('warning','LOCAL_LINK_SUSPECT',a.name,`${u} — ${st.reason}; public/research dosyasını kontrol et.`);}
        else if(/^\.{1,2}\//.test(u)&&/\.mdx?$/i.test(u)){checkedLocalLinks++;const st=exactFile(root,path.resolve(path.dirname(a.file),u),caseCache);if(!st.ok)add('warning','LOCAL_LINK_SUSPECT',a.name,`${u} — ${st.reason}; bağlantıyı elle kontrol et.`);}
        else skippedOtherRoutes++;
      }
    }
  }
  const stats={files:files.length,published:published.length,tr:published.filter(a=>a.data.language==='tr').length,en:published.filter(a=>a.data.language==='en').length,paired,drafts:articles.filter(a=>a.data.draft).length,summary:published.filter(a=>a.summary?.length).length,assetReferences:checkedAssets,uniqueAssets:assetPaths.size,missingAssets:missingAssets.size,checkedLocalLinks,skippedExternal,skippedFragments,skippedOtherRoutes,assetsChecked:canAssets};
  return {stats,issues,errors:issues.filter(x=>x.severity==='error').length,warnings:issues.filter(x=>x.severity==='warning').length};
}

function main(){
  const args=process.argv.slice(2);if(args.includes('--help')){console.log('node scripts/check-reflections.mjs [--strict] [--json] [--content-only]\n--strict: uyarılar da hata kodu üretir.\n--json: makine okunabilir rapor.\n--content-only: public dosyaları ve yerel bağlantıları atlar (yayın öncesinde kullanmayın).');return;}
  if(args.some(a=>!['--strict','--json','--content-only'].includes(a)))throw Error('Bilinmeyen seçenek. --help kullan.');
  const r=audit(process.cwd(),{assets:!args.includes('--content-only')});
  if(args.includes('--json'))console.log(JSON.stringify(r,null,2));else{
    const s=r.stats;console.log('\nBERK KÖKSAL | MAKALE BÜTÜNLÜK KONTROLÜ\n'+'='.repeat(55));
    console.log(`Dosya: ${s.files} | TR: ${s.tr} | EN: ${s.en} | İki dilli eser: ${s.paired} | Taslak: ${s.drafts}`);
    console.log(`Özeti olan: ${s.summary}/${s.published} | Görsel/dosya: ${s.assetsChecked?`${s.uniqueAssets} benzersiz, ${s.missingAssets} eksik`:'KONTROL EDİLMEDİ'}`);
    for(const level of ['error','warning']){const items=r.issues.filter(x=>x.severity===level);if(items.length)console.log(`\n${level==='error'?'KRİTİK HATALAR':'UYARILAR'} (${items.length})`);for(const x of items)console.log(`  [${x.code}] ${x.file}\n    ${x.message}`);}
    console.log(`\nSonuç: ${r.errors} kritik hata, ${r.warnings} uyarı.`);
    console.log(`Harici bağlantılar, sayfa içi anchor'lar ve diğer dinamik rotalar ağ/derleme kontrolü gerektirir; doğrulanmadı.`);
    console.log(r.errors||(args.includes('--strict')&&r.warnings)?'YAYIN ÖNCESİ KONTROL BAŞARISIZ.':'Kritik hata bulunmadı. Uyarılar varsa elle incele.');
    if(!s.assetsChecked)console.log('NOT: Bu içerik-only sonuç yayın için yeterli değildir.');
  }
  process.exitCode=r.errors||(args.includes('--strict')&&r.warnings)?1:0;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{main();}catch(e){console.error('Kontrol çalıştırılamadı:',e.message);process.exitCode=2;}}
