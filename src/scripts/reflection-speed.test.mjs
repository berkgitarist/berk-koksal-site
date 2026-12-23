import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createReflectionReader} from '../utils/reflection-audio.ts';

const rates = [0.75,0.9,1,1.1,1.25,1.5,1.75,1.9,2,2.5];
const cases = [...rates.map(rate=>[rate,rate]),[3,2.5],[0.5,0.75],[NaN,1]];

test('shared TR/EN speed menu preserves all old speeds and adds the four requested speeds', async()=>{
  const source = await readFile(new URL('../components/reflection-audio.astro',import.meta.url),'utf8');
  const menu = source.match(/<select data-ra-rate>(.*?)<\/select>/s)[1];
  assert.deepEqual([...menu.matchAll(/<option value="([\d.]+)"/g)].map(m=>Number(m[1])),rates);
  assert.ok(menu.includes('value="1" selected'));
});

test('native voices in both languages receive the requested rate, including 2.5x',()=>{
  for (const lang of ['tr','en']) for (const [rate,expected] of cases) {
    let request;
    const reader=createReflectionReader({synth:{paused:false,speak:u=>{request=u},resume(){},cancel(){}},makeUtterance:text=>({text}),chunks:[{text:'example',section:0,block:null}],lang,getVoice:()=>({lang}),getRate:()=>rate,onChange(){}});
    try {reader.play();assert.equal(request.rate,expected);} finally {reader.stop();}
  }
});

test('neural reader passes new rates to alternative transport without 1.5x clamp',()=>{
  for (const [rate,expected] of cases) {
    let received;
    const reader=createReflectionReader({synth:{paused:false,speak(){},resume(){},cancel(){}},makeUtterance:text=>({text}),chunks:[{text:'example',section:0,block:null}],lang:'tr',getVoice:()=>undefined,getRate:()=>rate,onChange(){},useAlternative:()=>true,startAlternative:(_text,speed)=>{received=speed;return()=>{}}});
    try {reader.play();assert.equal(received,expected);} finally {reader.stop();}
  }
});

test('worker synthesis uses requested speeds for both AI models (mocked ONNX)',async()=>{
  const worker=await readFile(new URL('../../public/reflection-voice/worker.js',import.meta.url),'utf8');
  const source=worker.slice(worker.indexOf('// Serial requests.'));
  assert.ok(source.startsWith('// Serial requests.'));
  let scale, currentVoice; const messages=[];
  const self={postMessage:msg=>messages.push(msg)};
  const config={num_symbols:256,audio:{sample_rate:22050},inference:{length_scale:1.1}};
  const session={inputNames:['input','input_lengths','scales'],run:async feeds=>{scale=feeds.scales.data[1];return {output:{data:new Float32Array([0.1]),dispose(){}}}}};
  const context={self,Float32Array,BigInt64Array,ort:{Tensor:class {constructor(_type,data){this.data=data;}}},setup:async(_id,voice)=>{currentVoice=voice;return {config,session}},phonemes:async()=>[1,2],message:(id,type,extra)=>messages.push({id,type,...extra})};
  runInNewContext(source,context);
  let id=0;
  for(const voice of ['antalia','ilkiz']) for(const [rate,expected] of cases){
    await self.onmessage({data:{id:++id,voice,text:'example',rate}});
    assert.equal(currentVoice,voice);
    assert.ok(Math.abs(scale-1.1/expected)<1e-6);
    assert.equal(messages.at(-1).type,'audio');
  }
});
