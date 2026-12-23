import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createReflectionReader} from '../utils/reflection-audio.ts';
import {NEURAL_CHOICES, neuralVoice, prepareNeuralText, describeNeuralProgress, createNeuralTransport} from '../utils/reflection-neural-client.ts';
import {MODELS} from '../../public/reflection-voice/models.mjs';
import voiceAssets from '../integrations/reflection-voice-assets.mjs';

test('only approved optional models are listed; no withdrawn or unlicensed models',()=>{
  assert.deepEqual(NEURAL_CHOICES.map(x=>x.model),MODELS.map(x=>x.id));
  assert.equal(neuralVoice('ai:antalia'),'antalia');assert.equal(neuralVoice('ai:unknown'),undefined);
  assert.ok(MODELS.every(x=>x.model.startsWith('https://huggingface.co/') && x.config.endsWith('.json')));
  assert.ok(!MODELS.some(x=>/dfki|fahrettin|fettah/.test(x.id)));
});
test('normalizes verse references for speech without changing the original',()=>{
  const text='[49:12] Örnek. 17:23–24 ve 2:30';
  assert.equal(prepareNeuralText(text),'[49. sure, 12. ayet] Örnek. 17. sure, 23 ile 24 arasındaki ayetler ve 2. sure, 30. ayet');
  assert.ok(describeNeuralProgress({stage:'download',loaded:3000000,total:64000000}).includes('3.0 MB / 64.0 MB'));
});
function setupReader(){const jobs=[],native=[],snap=[];let alternative=true;
 const reader=createReflectionReader({synth:{paused:false,speak:u=>native.push(u),resume(){},cancel(){}},makeUtterance:text=>({text}),chunks:['bir','iki','üç'].map(text=>({text,section:0,block:null})),lang:'tr',getVoice:()=>({lang:'tr-TR'}),getRate:()=>1.1,onChange:s=>snap.push(s),useAlternative:()=>alternative,startAlternative:(text,rate,end,error)=>{const j={text,rate,end,error,cancelled:false};jobs.push(j);return()=>{j.cancelled=true;}}});
 return {reader,jobs,native,mode:v=>{alternative=v;}};
}
test('neural reader advances only when the active audio completes',()=>{const f=setupReader();f.reader.play();assert.equal(f.jobs[0].text,'bir');f.jobs[0].end();assert.equal(f.jobs[1].text,'iki');f.jobs[1].end();f.jobs[2].end();assert.equal(f.reader.snapshot().status,'finished');assert.equal(f.jobs.length,3);});
test('pause, seek and engine switching ignore stale neural events',()=>{const f=setupReader();f.reader.play();f.reader.pause();assert.ok(f.jobs[0].cancelled);f.jobs[0].end();assert.equal(f.reader.snapshot().index,0);f.reader.seek(1);f.mode(false);f.reader.play();assert.equal(f.native[0].text,'iki');f.native[0].onend();assert.equal(f.reader.snapshot().index,2);f.reader.stop();});
test('neural error does not advance bookmark and native fallback remains available',()=>{const f=setupReader();f.reader.play();f.jobs[0].error('model-http-404');assert.equal(f.reader.snapshot().status,'error');assert.equal(f.reader.snapshot().index,0);f.mode(false);f.reader.play();assert.equal(f.native[0].text,'bir');f.reader.stop();});

test('transport unlocks on gesture, loads lazily, cancels stale jobs, releases resources',async()=>{
 const workers=[],contexts=[];let ended=0,failed=0;
 class MockWorker{constructor(url){this.url=url;workers.push(this);}postMessage(data){this.request=data;}terminate(){this.terminated=true;}}
 class MockContext{constructor(){this.state='suspended';this.destination={};contexts.push(this);}resume(){this.state='running';return Promise.resolve();}close(){this.state='closed';return Promise.resolve();}createBuffer(){return {copyToChannel(){}};}createBufferSource(){const source={connect(){},disconnect(){},start(){},stop(){}};this.source=source;return source;}}
 const originals={window:globalThis.window,Worker:globalThis.Worker};globalThis.window={AudioContext:MockContext};globalThis.Worker=MockWorker;
 try{const transport=createNeuralTransport();assert.equal(workers.length,0);await transport.unlock();assert.equal(contexts[0].state,'running');
 const cancel=transport.start('antalia','bir',1,()=>ended++,()=>failed++,()=>{});const w=workers[0];assert.equal(w.request.voice,'antalia');cancel();assert.ok(w.terminated);
 w.onmessage({data:{id:w.request.id,type:'audio',pcm:new Float32Array(2),sampleRate:22050}});assert.equal(ended,0);
 transport.start('ilkiz','iki',1,()=>ended++,()=>failed++,()=>{});const second=workers[1];second.onmessage({data:{id:second.request.id,type:'audio',pcm:new Float32Array(2),sampleRate:22050}});contexts[0].source.onended();assert.equal(ended,1);
 transport.start('ilkiz','üç',1,()=>ended++,()=>failed++,()=>{});assert.equal(workers.length,2);second.onmessage({data:{id:second.request.id,type:'error',error:'model-error'}});assert.equal(failed,1);assert.ok(second.terminated);transport.dispose();assert.equal(contexts[0].state,'closed');
 }finally{globalThis.window=originals.window;globalThis.Worker=originals.Worker;}
});
test('runtime copy integration requires every expected asset and does not fetch models',async()=>{
 const root=await mkdtemp(join(tmpdir(),'bk-voice-'));try{
 const definitions=[['onnxruntime-web','dist',['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']],['@diffusionstudio/piper-wasm','build',['piper_phonemize.js','piper_phonemize.wasm','piper_phonemize.data']]];
 for(const [pkg,dir,files] of definitions){const folder=join(root,'node_modules',pkg,dir);await mkdir(folder,{recursive:true});for(const file of files)await writeFile(join(folder,file),file);}
 const publicDir=join(root,'public');const hook=voiceAssets().hooks['astro:config:setup'];await hook({config:{root:pathToFileURL(root+'/'),publicDir:pathToFileURL(publicDir+'/')},logger:{info(){}}});
 for(const [, ,files] of definitions)for(const file of files)assert.equal(await readFile(join(publicDir,'reflection-voice','runtime',file),'utf8'),file);
 await rm(join(root,'node_modules','onnxruntime-web','dist','ort.wasm.min.mjs'));await assert.rejects(()=>hook({config:{root:pathToFileURL(root+'/'),publicDir:pathToFileURL(publicDir+'/')},logger:{info(){}}}),/Missing neural voice asset/);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('neural panel is Turkish only; original Pagefind ignore is preserved',async()=>{
 const s=await readFile(new URL('../components/reflection-audio.astro',import.meta.url),'utf8');assert.ok(s.includes('{tr && <div data-ra-neural-info'));assert.ok(s.includes('data-pagefind-ignore'));assert.ok(s.includes('VOICE-CREDITS.txt'));
 const c=await readFile(new URL('../utils/reflection-audio-client.ts',import.meta.url),'utf8');assert.ok(c.includes('tr && supportsNeuralAudio()'));assert.ok(c.includes('online.checked = false'));
});
