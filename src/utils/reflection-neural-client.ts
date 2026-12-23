/** Optional local neural TTS transport. No models or runtime are loaded until play/preview. */
export const NEURAL_CHOICES = [
  { id: 'ai:antalia', label: 'Antalia — Kadın · AI (64 MB)', model: 'antalia' },
  { id: 'ai:ilkiz', label: 'İlkiz — Kadın · AI (64 MB)', model: 'ilkiz' },
] as const;
export type NeuralVoice = typeof NEURAL_CHOICES[number]['model'];
export type NeuralProgress = {stage: string; loaded?: number; total?: number};
export function neuralVoice(value: string): NeuralVoice | undefined {
  return NEURAL_CHOICES.find(v => v.id === value)?.model;
}
/** Keep the original text untouched. Avoid TTS treating verse references as clock times. */
export function prepareNeuralText(text: string): string {
  return text.replace(/\b(\d{1,3}):(\d{1,3})(?:[–—-](\d{1,3}))?(?!\d|:)/gu, (_, surah, verse, end) =>
    `${surah}. sure, ${verse}${end ? ` ile ${end} arasındaki ayetler` : '. ayet'}`);
}
export function supportsNeuralAudio(): boolean {
  return typeof Worker === 'function' && typeof WebAssembly === 'object' && typeof BigInt64Array === 'function' &&
    (typeof AudioContext === 'function' || typeof (window as any).webkitAudioContext === 'function');
}
export function describeNeuralProgress(p: NeuralProgress): string {
  switch(p.stage) {
    case 'runtime': return 'Ses motoru hazırlanıyor…';
    case 'cached': return 'Kayıtlı ses modeli yükleniyor…';
    case 'download': return `Ses modeli indiriliyor… ${((p.loaded ?? 0)/1e6).toFixed(1)} MB${p.total ? ` / ${(p.total/1e6).toFixed(1)} MB` : ''}`;
    case 'prepare': return 'Ses modeli başlatılıyor…';
    case 'synthesize': return 'Metin seslendiriliyor…';
    case 'audio': return 'Okunuyor…';
    case 'cache-unavailable': return 'Depolama kullanılamıyor; ses modeli tekrar indirilebilir.';
    default: return 'Ses hazırlanıyor…';
  }
}

interface Job {
  id:number;
  end:()=>void;
  error:(reason:string)=>void;
  progress:(p:NeuralProgress)=>void;
  source?: AudioBufferSourceNode;
  timer?: ReturnType<typeof setTimeout>;
}
export function createNeuralTransport() {
  let ctx: AudioContext | undefined;
  let worker: Worker | undefined;
  let workerVoice: NeuralVoice | undefined;
  let serial=0;
  let active:Job|undefined;
  let disposed=false;
  function killWorker() { worker?.terminate(); worker=undefined; workerVoice=undefined; }
  function cancel() {
    const job=active; active=undefined;
    if(!job) return;
    if(job.timer !== undefined) clearTimeout(job.timer);
    if(job.source) { job.source.onended=null; try{job.source.stop();}catch{} job.source.disconnect(); }
    else killWorker(); // No abandoned model download / inference jobs.
  }
  function fail(job:Job,reason:string) { if(active!==job) return; cancel(); killWorker(); job.error(reason); }
  // Must be called from the user gesture before the async model download starts (iOS/Android).
  function unlock(): Promise<void> {
    if(disposed) return Promise.reject(new Error('disposed'));
    try {
      const Ctor=window.AudioContext || (window as any).webkitAudioContext;
      if(!ctx || ctx.state==='closed') ctx=new Ctor() as AudioContext;
      return ctx.state==='running' ? Promise.resolve() : ctx.resume();
    } catch(e) { return Promise.reject(e); }
  }
  function start(voice:NeuralVoice,text:string,rate:number,end:()=>void,error:(reason:string)=>void,progress:(p:NeuralProgress)=>void):()=>void {
    if(disposed) { queueMicrotask(()=>error('disposed'));return ()=>{}; }
    cancel();
    const job:Job={id:++serial,end,error,progress}; active=job;
    job.timer=setTimeout(()=>fail(job,'timeout'),300000);
    try {
      if(!ctx) throw new Error('audio-locked');
      if(!worker || workerVoice!==voice) {
        killWorker();
        worker=new Worker('/reflection-voice/worker.js'); workerVoice=voice;
        worker.onerror=()=>{if(active)fail(active,'worker-error');};
        worker.onmessageerror=()=>{if(active)fail(active,'worker-message-error');};
        worker.onmessage=({data})=>{
          const current=active;
          if(!current || current.id!==data?.id) return;
          if(data.type==='progress') {current.progress(data);return;}
          if(data.type==='error') {fail(current,String(data.error || 'model-error'));return;}
          if(data.type!=='audio') return;
          try {
            if(!ctx || ctx.state!=='running') throw new Error('audio-locked');
            const pcm=data.pcm;
            if(!(pcm instanceof Float32Array)||!pcm.length||pcm.length>12_000_000||!Number.isFinite(data.sampleRate)||data.sampleRate<8000||data.sampleRate>48000) throw new Error('invalid-audio');
            const buffer=ctx.createBuffer(1,pcm.length,data.sampleRate);
            buffer.copyToChannel(pcm,0);
            const source=ctx.createBufferSource(); source.buffer=buffer; source.connect(ctx.destination);
            current.source=source;
            source.onended=()=>{if(active!==current)return;active=undefined;clearTimeout(current.timer);source.disconnect();current.end();};
            source.start(); current.progress({stage:'audio'});
          } catch(e) {fail(current,e instanceof Error?e.message:'audio-error');}
        };
      }
      progress({stage:'runtime'});
      worker.postMessage({id:job.id,voice,text:prepareNeuralText(text),rate});
    } catch(e) { queueMicrotask(()=>fail(job,e instanceof Error?e.message:'worker-error')); }
    return ()=>{ if(active===job)cancel(); };
  }
  function release() {cancel();killWorker();}
  function dispose() { disposed=true;release();if(ctx)void ctx.close().catch(()=>{});ctx=undefined; }
  async function clearModels() {cancel();killWorker(); if(typeof caches!=='undefined')await caches.delete('bk-reflection-voice-models-v2');}
  return {unlock,start,cancel,release,dispose,clearModels};
}
