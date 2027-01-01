import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { audit, readArticle } from './check-reflections.mjs';

const script=fileURLToPath(new URL('./check-reflections.mjs',import.meta.url));
const fm=(lang,id='example',extra='')=>`---\ntitle: "Example"\ndescription: >-\n  A multi-line description.\n  It is preserved.\ncategory: "Quran Reflections"\npublishDate: 2027-01-01\nlanguage: "${lang}"\nreflectionId: "${id}"\nimage: "/images/writings/${lang}.png"\nprimaryVerses:\n  - "2:32"\nrelatedVerses: ["17:36"]\ntopics: [knowledge]\n${extra}---\n`;
const summary=(lang,ref='2:32',quote=lang==='tr'?'Biz yalnızca bize öğrettiğin şeyleri biliriz.':'We know only what You have taught us.')=>`<details class="article-summary">\n<summary><strong>${lang==='tr'?'Özet':'Summary'}:</strong></summary>\n<div class="article-summary__content"><section class="article-summary__section"><blockquote><p><strong>${ref}</strong> — ${quote}</p></blockquote></section></div>\n</details>\n`;
function setup(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'reflection-integrity-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const dir=path.join(root,'src/content/writings'),pub=path.join(root,'public/images/writings');fs.mkdirSync(dir,{recursive:true});fs.mkdirSync(pub,{recursive:true});const put=(name,text)=>fs.writeFileSync(path.join(dir,name),text);put('example-tr.md',fm('tr')+'# Türkçe metin\n\n'+summary('tr'));put('example-en.md',fm('en')+'# English text\n\n'+summary('en'));for(const lang of ['tr','en'])fs.writeFileSync(path.join(pub,lang+'.png'),'test placeholder');return {root,dir,pub,put};}
const codes=r=>r.issues.map(x=>x.code);

test('valid bilingual archive; files remain unchanged',t=>{const f=setup(t);const before=fs.readFileSync(path.join(f.dir,'example-tr.md'));const r=audit(f.root);assert.equal(r.errors,0);assert.equal(r.warnings,0);assert.equal(r.stats.paired,1);assert.equal(r.stats.uniqueAssets,2);assert.deepEqual(fs.readFileSync(path.join(f.dir,'example-tr.md')),before);});
test('UTF-8 BOM, Windows CRLF, block and inline metadata lists',()=>{const data=readArticle('\uFEFF'+fm('tr').replace(/\n/g,'\r\n')+'Text').data;assert.deepEqual(data.primaryVerses,['2:32']);assert.deepEqual(data.relatedVerses,['17:36']);assert.deepEqual(data.topics,['knowledge']);});
test('missing image blocks publication; case mismatch is caught even on Windows',t=>{const f=setup(t);fs.renameSync(path.join(f.pub,'en.png'),path.join(f.pub,'EN.png'));fs.unlinkSync(path.join(f.pub,'tr.png'));const r=audit(f.root);assert.equal(r.errors,2);assert.equal(r.stats.missingAssets,2);assert.ok(r.issues.some(x=>x.message.includes('Büyük/küçük')));assert.equal(spawnSync(process.execPath,[script],{cwd:f.root}).status,1);});
test('missing counterpart, ambiguous identity and invalid language',t=>{const f=setup(t);fs.unlinkSync(path.join(f.dir,'example-en.md'));assert.ok(codes(audit(f.root)).includes('PAIR_INVALID'));f.put('duplicate-tr.md',fm('tr')+'A different body\n'+summary('tr'));assert.equal(audit(f.root).stats.paired,0);f.put('wrong-en.md',fm('tr','other')+'Different body\n'+summary('tr'));assert.ok(codes(audit(f.root)).includes('LANGUAGE_FILENAME'));});
test('missing reflectionId and duplicate body are critical',t=>{const f=setup(t);const a=fs.readFileSync(path.join(f.dir,'example-tr.md'),'utf8');f.put('copy-tr.md',a.replace('reflectionId: "example"\n',''));const c=codes(audit(f.root));assert.ok(c.includes('ID_INVALID'));assert.ok(c.includes('BODY_DUPLICATE'));});
test('broken summary markup and reference mismatch detected',t=>{const f=setup(t);f.put('example-en.md',fm('en')+'# English\n'+summary('en','17:36').replace('</section>',''));const r=audit(f.root);assert.ok(codes(r).includes('SUMMARY_MARKUP'));assert.ok(codes(r).includes('SUMMARY_REFERENCE_MISMATCH'));});
test('an H2 introducing an accordion is not counted as a duplicate summary',t=>{const f=setup(t);f.put('example-en.md',fm('en')+'## Summary\n\n'+summary('en'));const r=audit(f.root);assert.equal(r.errors,0);assert.equal(r.warnings,0);});
test('foreign-language helper verse warning; deliberately tagged translations accepted',t=>{const f=setup(t);const quote='Biz yalnızca bize öğrettiğin şeyleri biliriz.';f.put('example-en.md',fm('en')+'# English\n'+summary('en','2:32',quote));assert.ok(codes(audit(f.root)).includes('SUMMARY_LANGUAGE_SUSPECT'));f.put('example-en.md',fm('en')+'# English\n'+summary('en','2:32',quote).replace('<p>','<p lang="tr">'));assert.ok(!codes(audit(f.root)).includes('SUMMARY_LANGUAGE_SUSPECT'));});
test('drafts excluded from published pairing; missing summary is warning and strict blocks',t=>{const f=setup(t);f.put('draft-tr.md',fm('tr','draft','draft: true\n')+'# Draft');f.put('example-en.md',fm('en')+'# No summary');const r=audit(f.root);assert.equal(r.errors,0);assert.equal(r.stats.drafts,1);assert.equal(r.stats.paired,1);assert.ok(codes(r).includes('SUMMARY_MISSING'));assert.equal(spawnSync(process.execPath,[script],{cwd:f.root}).status,0);assert.equal(spawnSync(process.execPath,[script,'--strict'],{cwd:f.root}).status,1);});
test('inline, HTML and reference images plus missing article link',t=>{const f=setup(t);f.put('example-en.md',fm('en')+summary('en')+'\n![map](/images/writings/map.png)\n<img src="/images/writings/map2.png" />\n![ref][a]\n\n[a]: /images/writings/map3.png\n\n[other](/tr/writings/not-found/)\n');const r=audit(f.root);assert.equal(r.stats.missingAssets,3);assert.ok(codes(r).includes('ARTICLE_LINK_MISSING'));});
test('unclosed summary and invalid reference metadata block',t=>{const f=setup(t);f.put('example-en.md',fm('en').replace('"2:32"','"2:999"')+summary('en').replace('</details>',''));const c=codes(audit(f.root));assert.ok(c.includes('SUMMARY_UNCLOSED'));assert.ok(c.includes('RESEARCH_INVALID'));});

test('absolute links to own site are checked as local article routes',t=>{const f=setup(t);f.put('example-en.md',fm('en')+summary('en')+'\n[existing](https://www.berkkoksal.com/tr/writings/example-tr/#x)\n[missing](https://berkkoksal.com/writings/missing/)\n[external](https://example.org/writings/missing/)');const r=audit(f.root);assert.equal(r.stats.checkedLocalLinks,2);assert.equal(r.stats.skippedExternal,1);assert.equal(r.issues.filter(x=>x.code==='ARTICLE_LINK_MISSING').length,1);});

test('opposite language prefix produces an actionable warning',t=>{const f=setup(t);f.put('example-en.md',fm('en')+summary('en')+'\n[old link](https://www.berkkoksal.com/writings/example-tr/)');const r=audit(f.root);assert.equal(r.errors,0);assert.ok(r.issues.some(x=>x.code==='ARTICLE_LINK_LANGUAGE_PATH'&&x.message.includes('/tr/writings/example-tr/')));});


test('repeated tagged verse quotations do not count as repeated prose',t=>{
  const f=setup(t);
  const quote='<blockquote data-verse="2:32" data-language="en"><p lang="en">'+('A long test citation, intentionally repeated in multiple sections. '.repeat(5))+'</p></blockquote>';
  f.put('example-en.md',fm('en')+summary('en')+'\n'+Array.from({length:6},(_,i)=>`## Section ${i+1}\n\n${quote}`).join('\n\n'));
  const before=fs.readFileSync(path.join(f.dir,'example-en.md'));
  const r=audit(f.root);assert.equal(r.errors,0);assert.ok(!codes(r).includes('BODY_REPETITION'));assert.deepEqual(fs.readFileSync(path.join(f.dir,'example-en.md')),before);
});

test('actual repeated prose remains detectable with verse quotations excluded',t=>{
  const f=setup(t);
  const prose='This is a long example of original prose used to ensure the repetition detector still notices duplicated article content after the filtering change. It must not be hidden by valid verse citations. '.repeat(2);
  const quote='<blockquote data-verse="2:32"><p>'+('A long example quotation. '.repeat(10))+'</p></blockquote>';
  f.put('example-en.md',fm('en')+summary('en')+'\n'+Array.from({length:6},(_,i)=>`## Section ${i+1}\n\n${prose}\n\n${quote}`).join('\n\n'));
  assert.ok(codes(audit(f.root)).includes('BODY_REPETITION'));
});

test('ordinary or incorrectly tagged blockquotes are not silently excluded',t=>{
  const f=setup(t);
  const quote='<blockquote data-verse="2:999"><p>'+('A long ordinary quotation with an invalid verse label. '.repeat(6))+'</p></blockquote>';
  f.put('example-en.md',fm('en')+summary('en')+'\n'+Array.from({length:6},(_,i)=>`## Section ${i+1}\n\n${quote}`).join('\n\n'));
  assert.ok(codes(audit(f.root)).includes('BODY_REPETITION'));
});


test('public research notes are checked without adding articles',t=>{const f=setup(t);const research=path.join(f.root,'public/research');fs.mkdirSync(research);const url='/research/notes.md';for(const lang of ['tr','en'])f.put('example-'+lang+'.md',fm(lang)+summary(lang)+'\n[Research]('+url+')\n');let r=audit(f.root);assert.equal(r.errors,0);assert.equal(r.issues.filter(x=>x.code==='LOCAL_LINK_SUSPECT').length,2);fs.writeFileSync(path.join(research,'notes.md'),'# Research notes');r=audit(f.root);assert.equal(r.errors,0);assert.equal(r.warnings,0);assert.equal(r.stats.paired,1);assert.equal(r.stats.files,2);assert.equal(r.stats.checkedLocalLinks,2);});
