/* Dedicated classic worker. Piper phonemizer and ONNX execute here, off the UI thread. */
let loaded = null;
let ort = null;
let factory = null;
let phonemizer = null;
let phonemeOutput = [];
const base = new URL('./runtime/', self.location.href);
const registry = import('./models.mjs');
const message = (id, type, extra = {}) => self.postMessage({ id, type, ...extra });

async function modelBlob(url, id, report) {
  const { CACHE_NAME } = await registry;
  let cache;
  try { cache = await caches.open(CACHE_NAME); } catch { /* private mode or quota */ }
  let response;
  try { response = await cache?.match(url); } catch {}
  if (response) { if (report) message(id, 'progress', { stage: 'cached' }); return response.blob(); }
  response = await fetch(url, { credentials:'omit', referrerPolicy:'no-referrer' });
  if (!response.ok) throw new Error(`model-http-${response.status}`);
  const total = Number(response.headers.get('Content-Length')) || 0;
  let blob;
  if (report && response.body) {
    const reader = response.body.getReader();
    let received = 0, previous = 0;
    const pieces = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > 100 * 1024 * 1024) { await reader.cancel(); throw new Error('model-too-large'); }
      pieces.push(value);
      if (received - previous >= 512 * 1024) { previous = received; message(id,'progress',{stage:'download',loaded:received,total}); }
    }
    blob = new Blob(pieces, {type:'application/octet-stream'});
  } else blob = await response.blob();
  try { if (cache) await cache.put(url, new Response(blob, {headers:{'Content-Type':blob.type || 'application/octet-stream'}})); } catch { message(id, 'progress', {stage:'cache-unavailable'}); }
  return blob;
}

async function setup(id, modelId) {
  if (loaded?.id === modelId) return loaded;
  const { MODELS } = await registry;
  const model = MODELS.find(m => m.id === modelId);
  if (!model) throw new Error('unknown-voice');
  if (loaded) { await loaded.session.release(); loaded = null; }
  message(id,'progress',{stage:'runtime'});
  if (!ort) {
    ort = await import(new URL('ort.wasm.min.mjs',base).href);
    ort.env.wasm.numThreads = 1; // No SharedArrayBuffer / COOP/COEP dependency; lower mobile memory pressure.
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = base.href;
  }
  if (!factory) {
    importScripts(new URL('piper_phonemize.js',base).href);
    factory = self.createPiperPhonemize;
    if (typeof factory !== 'function' && typeof createPiperPhonemize === 'function') factory = createPiperPhonemize;
    if (typeof factory !== 'function') throw new Error('phonemizer-unavailable');
  }
  const config = JSON.parse(await (await modelBlob(model.config,id,false)).text());
  if (config.espeak?.voice !== 'tr' || config.num_speakers !== 1 || config.phoneme_type !== 'espeak') throw new Error('unsupported-model-config');
  if (!Number.isFinite(config.audio?.sample_rate) || config.audio.sample_rate < 8000 || config.audio.sample_rate > 48000) throw new Error('invalid-sample-rate');
  const bytes = await (await modelBlob(model.model,id,true)).arrayBuffer();
  message(id,'progress',{stage:'prepare'});
  const session = await ort.InferenceSession.create(bytes,{executionProviders:['wasm'], graphOptimizationLevel:'all'});
  loaded = {id:modelId,config,session};
  return loaded;
}

// Piper/espeak returns phoneme IDs using its standard map. No mutation of the article DOM.
async function phonemes(text, config) {
  if (!phonemizer) {
    phonemizer = await factory({
      noInitialRun:true,
      print: value => { try { const out = JSON.parse(value); if (Array.isArray(out.phoneme_ids)) phonemeOutput.push(...out.phoneme_ids); } catch {} },
      printErr: value => console.warn('[reflection-voice phonemizer]',value),
      locateFile: file => new URL(file.split('/').pop(),base).href,
    });
  }
  phonemeOutput = [];
  try {phonemizer.callMain(['-l',config.espeak.voice,'--input',JSON.stringify([{text}]),'--espeak_data','/espeak-ng-data']);}
  catch(error){if(error?.status!==0)throw error;}
  if (!phonemeOutput?.length) throw new Error('empty-phonemes');
  return phonemeOutput;
}

// Serial requests. Client terminates this worker on cancellation during inference / on voice change.
let busy = false;
self.onmessage = async ({data}) => {
  const {id, voice, text, rate} = data || {};
  if (busy || !Number.isSafeInteger(id) || typeof text !== 'string' || !text.trim() || text.length > 1200) { message(id,'error',{error:'invalid-request'}); return; }
  busy = true;
  try {
    const {config,session} = await setup(id,voice);
    message(id,'progress',{stage:'synthesize'});
    const ids = await phonemes(text,config);
    const speed = Math.max(.75,Math.min(2.5,Number(rate)||1));
    const inference = config.inference || {};
    if(ids.some(n=>!Number.isInteger(n)||n<0||n>=config.num_symbols))throw new Error('invalid-phoneme-ids');
    const feeds = {
      input: new ort.Tensor('int64', BigInt64Array.from(ids, n => BigInt(n)), [1,ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)),[1]),
      scales: new ort.Tensor('float32',Float32Array.of(inference.noise_scale??0.667,(inference.length_scale??1)/speed,inference.noise_w??0.8),[3]),
    };
    if (session.inputNames.includes('sid')) feeds.sid = new ort.Tensor('int64',BigInt64Array.of(0n),[1]);
    const output = await session.run(feeds);
    const samples = output.output?.data;
    if (!(samples instanceof Float32Array) || !samples.length) throw new Error('empty-audio');
    // Transfer an owned copy, never transfer ONNX's internal heap.
    const pcm = new Float32Array(samples);
    for (const value of Object.values(output)) value.dispose?.();
    self.postMessage({id,type:'audio',sampleRate:config.audio.sample_rate,pcm},[pcm.buffer]);
  } catch(error) { message(id,'error',{error:String(error?.message || error).slice(0,200)}); }
  finally { busy=false; }
};
