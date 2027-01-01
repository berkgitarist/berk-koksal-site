import { buildReadingPlan, createReflectionReader, matchingVoices, type AudioLanguage, type ReaderSnapshot } from './reflection-audio';

import { createNeuralTransport, describeNeuralProgress, neuralVoice, NEURAL_CHOICES, supportsNeuralAudio } from './reflection-neural-client';

export function mountReflectionAudio() {
  const panel = document.querySelector<HTMLElement>('[data-reflection-audio]');
  if (!panel || panel.dataset.ready === 'true') return;
  panel.dataset.ready = 'true';
  const article = panel.closest('article')?.querySelector('.writing-prose');
  const lang: AudioLanguage = panel.dataset.language === 'tr' ? 'tr' : 'en';
  const tr = lang === 'tr';
  const el = <T extends HTMLElement>(name: string) => panel.querySelector<T>(`[data-ra-${name}]`)!;
  const unavailable = el<HTMLElement>('unavailable');
  const nativeAvailable = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  const neuralAvailable = tr && supportsNeuralAudio();
  if (!article || (!nativeAvailable && !neuralAvailable)) {
    unavailable.textContent = tr ? 'Bu tarayıcı sesli okumayı desteklemiyor. Başka bir tarayıcı veya cihaz deneyebilirsin.' : 'This browser does not support text-to-speech. Try another browser or device.';
    return;
  }
  const plan = buildReadingPlan(article, lang);
  if (!plan.chunks.length) {
    unavailable.textContent = tr ? 'Okunabilecek metin bulunamadı.' : 'No readable text found.';
    return;
  }
  const nativeSynth = nativeAvailable ? window.speechSynthesis : undefined;
  const synth = nativeSynth ?? {paused:false,speak:()=>{},cancel:()=>{},resume:()=>{}};
  const neural = neuralAvailable ? createNeuralTransport() : undefined;
  const preview = panel.querySelector<HTMLButtonElement>('[data-ra-preview]');
  const clearModels = panel.querySelector<HTMLButtonElement>('[data-ra-clear-models]');
  const neuralInfo = panel.querySelector<HTMLElement>('[data-ra-neural-info]');
  const neuralStatus = panel.querySelector<HTMLElement>('[data-ra-neural-status]');
  let actionSerial = 0;
  let cancelPreview: (() => void) | undefined;
  let preparing = false;
  let approvedNeural: ReturnType<typeof neuralVoice>;
  if (neuralInfo) neuralInfo.hidden = !neuralAvailable;
  const unsupported = panel.querySelector<HTMLElement>('[data-ra-neural-unsupported]');
  if (unsupported) unsupported.hidden = neuralAvailable;
  const voice = el<HTMLSelectElement>('voice'), rate = el<HTMLSelectElement>('rate');
  const online = el<HTMLInputElement>('online'), position = el<HTMLInputElement>('position');
  const section = el<HTMLSelectElement>('section'), status = el<HTMLElement>('status'), count = el<HTMLElement>('count');
  const play = el<HTMLButtonElement>('play'), prev = el<HTMLButtonElement>('prev'), next = el<HTMLButtonElement>('next');
  const stop = el<HTMLButtonElement>('stop'), locate = el<HTMLButtonElement>('locate');
  const controls = el<HTMLElement>('controls');
  const header = el<HTMLElement>('header');
  const settings = el<HTMLElement>('settings');
  const toggle = el<HTMLButtonElement>('toggle');
  const follow = el<HTMLInputElement>('follow');
  const mini = el<HTMLElement>('mini');
  const miniPlay = el<HTMLButtonElement>('mini-play'), miniStop = el<HTMLButtonElement>('mini-stop');
  let playbackStarted = false;
  let preparingPlayback = false;
  let followFrame: number | undefined;
  toggle.addEventListener('click', () => {
    settings.hidden = !settings.hidden;
    toggle.setAttribute('aria-expanded', String(!settings.hidden));
  });
  // The same playback handlers are used from both control locations.
  miniPlay.addEventListener('click', () => play.click());
  miniStop.addEventListener('click', () => stop.click());
  const prefix = `bk:reader:v1:`;
  const bookmarkKey = `${prefix}position:${panel.dataset.articlePath ?? location.pathname}`;
  const prefsKey = `${prefix}prefs:${lang}`;
  function read(key: string): any { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } }
  function save(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode or storage limit */ } }
  const prefs = read(prefsKey);
  if (prefs && Array.from(rate.options).some(o => o.value === prefs.rate)) rate.value = prefs.rate;
  // Remote services are opt-in for each visit, even if a remote voice was used earlier.
  online.checked = false;
  let preferredVoice = typeof prefs?.voice === 'string' ? prefs.voice : '';
  let voices: SpeechSynthesisVoice[] = [];
  let highlighted: Element | null = null;
  function selectedVoice() { return voices.find(v => v.voiceURI === voice.value); }
  function selectedNeural() { return neuralAvailable ? neuralVoice(voice.value) : undefined; }
  function hasVoice() { return Boolean(selectedVoice() || selectedNeural()); }
  function setNeuralStatus(text: string) { if (neuralStatus) neuralStatus.textContent = text; }
  function endPreview() { if (cancelPreview) { cancelPreview(); cancelPreview=undefined; } if(preview) preview.textContent='Örnek sesi dinle'; }
  function invalidateAction() { actionSerial++; preparing=false; preparingPlayback=false; endPreview(); }
  function rememberPrefs() { save(prefsKey, { voice: preferredVoice, rate: rate.value }); }
  const labels = {
    idle: tr ? 'Dinlemeye hazır' : 'Ready to listen',
    playing: tr ? 'Okunuyor…' : 'Reading…',
    paused: tr ? 'Duraklatıldı' : 'Paused',
    finished: tr ? 'Tefekkür tamamlandı' : 'Reflection completed',
    error: tr ? 'Seslendirme kesildi. Devam etmeyi veya farklı bir ses seçmeyi dene.' : 'Reading interrupted. Try resuming or selecting another voice.',
    missing: tr ? 'Türkçe yerel ses bulunamadı. Cihazına Türkçe ses ekleyebilir veya çevrimiçi sesleri gösterebilirsin.' : 'No English local voice found. Install an English device voice or show online voices.',
    missingAll: tr ? 'Türkçe ses bulunamadı. Cihazının ses ve dil ayarlarını kontrol et.' : 'No English voice found. Check your device’s language and voice settings.',
  };
  for (const [i, s] of plan.sections.entries()) section.add(new Option(s.label, String(i)));
  position.max = String(plan.chunks.length);
  function sectionIndex(index: number) { return plan.chunks[Math.min(index, plan.chunks.length - 1)]?.section ?? 0; }
  function cancelFollow() {
    if (followFrame !== undefined) cancelAnimationFrame(followFrame);
    followFrame = undefined;
  }
  function centerReadingBlock(block: Element, automatic = false) {
    cancelFollow();
    // The reading plan includes collapsed article summaries. Open ancestors so
    // the highlighted paragraph has a real layout box before scrolling.
    for (let p = block.parentElement; p && p !== article; p = p.parentElement) {
      if (p.tagName === 'DETAILS') (p as HTMLDetailsElement).open = true;
    }
    followFrame = requestAnimationFrame(() => {
      followFrame = undefined;
      if (!block.isConnected || (automatic && (!follow.checked || highlighted !== block))) return;
      const rect = block.getBoundingClientRect();
      if (!rect.height) return;
      const viewport = window.visualViewport;
      const center = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) / 2;
      const delta = rect.top + rect.height / 2 - center;
      if (Math.abs(delta) < 12) return;
      window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    });
  }
  function syncMini(s: ReaderSnapshot) {
    const r = header.getBoundingClientRect();
    const inView = r.height > 0 && r.bottom > 60 && r.top < window.innerHeight - 45;
    const active = playbackStarted && (preparingPlayback || s.status === 'playing' || s.status === 'paused' || s.status === 'error');
    mini.hidden = !active || inView;
  }
  function update(s: ReaderSnapshot) {
    const si = sectionIndex(s.index);
    position.value = String(s.index);
    section.value = String(si);
    count.textContent = `${Math.round(s.index / s.total * 100)}% · ${Math.min(s.index + 1, s.total)}/${s.total}`;
    position.setAttribute('aria-valuetext', tr ? `${Math.round(s.index / s.total * 100)} yüzde` : `${Math.round(s.index / s.total * 100)} percent`);
    const msg = !hasVoice() ? (online.checked ? labels.missingAll : labels.missing) : labels[s.status];
    if (s.status === 'error' && selectedNeural()) setNeuralStatus(`Yapay zekâ sesi başlatılamadı (${s.error}). Devam et veya cihaz sesi seç.`);
    else if (s.status !== 'playing' && !cancelPreview && !preparing) setNeuralStatus('');
    if (status.textContent !== msg) status.textContent = msg;
    const playLabel = preparingPlayback ? (tr ? 'İptal' : 'Cancel') : s.status === 'playing' ? (tr ? 'Duraklat' : 'Pause') : s.status === 'finished' ? (tr ? 'Yeniden dinle' : 'Listen again') : s.status === 'paused' || s.status === 'error' || s.index > 0 ? (tr ? 'Devam et' : 'Resume') : (tr ? 'Dinle' : 'Listen');
    const playIcon = preparingPlayback ? '■' : s.status === 'playing' ? 'Ⅱ' : '▶';
    el('play-label').textContent = playLabel;
    el('play-icon').textContent = playIcon;
    el('mini-label').textContent = playLabel;
    el('mini-icon').textContent = playIcon;
    el('mini-count').textContent = `${Math.round(s.index / s.total * 100)}%`;
    play.disabled = !hasVoice() && !preparingPlayback && s.status !== 'playing';
    miniPlay.disabled = play.disabled;
    if (preview) preview.disabled = !selectedNeural();
    if (clearModels) clearModels.disabled = !neuralAvailable;
    prev.disabled = si <= 0;
    next.disabled = si >= plan.sections.length - 1;
    stop.disabled = !preparingPlayback && s.index === 0 && s.status === 'idle';
    miniStop.disabled = stop.disabled;
    locate.disabled = s.index >= s.total || !plan.chunks[s.index]?.block;
    const target = s.status === 'playing' ? plan.chunks[s.index]?.block ?? null : null;
    if (target !== highlighted) {
      cancelFollow();
      highlighted?.classList.remove('ra-reading-block');
      target?.classList.add('ra-reading-block');
      highlighted = target;
      if (target && follow.checked) centerReadingBlock(target, true);
    }
    if (s.status === 'finished') playbackStarted = false;
    syncMini(s);
    save(bookmarkKey, { signature: plan.signature, index: s.status === 'finished' ? 0 : s.index });
  }
  const reader = createReflectionReader({ synth, makeUtterance: text => new SpeechSynthesisUtterance(text), chunks: plan.chunks, lang, getVoice: selectedVoice, getRate: () => Number(rate.value), onChange: update,
    useAlternative: () => Boolean(selectedNeural() && selectedNeural() === approvedNeural),
    startAlternative: (text, speed, end, error) => {
      const model = selectedNeural();
      if (!model || !neural) { queueMicrotask(() => error('voice-unavailable')); return () => {}; }
      return neural.start(model, text, speed, end, error, p => setNeuralStatus(describeNeuralProgress(p)));
    },
  });
  function refreshVoices() {
    const current = voice.value;
    voices = matchingVoices(nativeSynth?.getVoices() ?? [], lang).filter(v => online.checked || v.localService);
    voice.replaceChildren();
    if (voices.length) {
      const group = document.createElement('optgroup'); group.label = tr ? 'Cihaz ve tarayıcı sesleri' : 'Device and browser voices';
      for (const v of voices) group.append(new Option(`${v.name} (${v.lang}${v.localService ? '' : tr ? ', çevrimiçi' : ', online'})`, v.voiceURI));
      voice.append(group);
    }
    if (neuralAvailable) {
      const group = document.createElement('optgroup'); group.label = 'Yapay zekâ sesleri (isteğe bağlı)';
      for (const v of NEURAL_CHOICES) group.append(new Option(v.label, v.id));
      voice.append(group);
    }
    if (!voice.options.length) voice.add(new Option(tr ? 'Uygun ses yok' : 'No matching voice', ''));
    const options = Array.from(voice.options);
    const preserveCurrent = preferredVoice || (reader.snapshot().status === 'playing' || preparing || cancelPreview ? current : '');
    const chosen = options.find(v => v.value === preserveCurrent) ?? options[0];
    if (chosen) voice.value = chosen.value;
    if (current && current !== voice.value && reader.snapshot().status === 'playing') reader.pause();
    voice.disabled = !hasVoice();
    update(reader.snapshot());
  }
  function move(index: number) { const wasPlaying = reader.snapshot().status === 'playing'; invalidateAction(); reader.seek(index); if (wasPlaying && index < plan.chunks.length) reader.play(); }
  play.addEventListener('click', () => {
    if (preparing) { invalidateAction(); update(reader.snapshot()); return; }
    invalidateAction();
    if (reader.snapshot().status === 'playing') { reader.pause(); return; }
    refreshVoices();
    if (!hasVoice()) return;
    playbackStarted = true;
    if (selectedNeural() && neural) {
      const ticket = actionSerial; const model = selectedNeural(); preparing=true; preparingPlayback=true;
      update(reader.snapshot());
      setNeuralStatus('Ses çıkışı hazırlanıyor…');
      // unlock invokes AudioContext.resume during this click, before any network wait.
      void neural.unlock().then(() => { if (ticket !== actionSerial || selectedNeural() !== model) { if(ticket === actionSerial) { preparing=false; preparingPlayback=false; update(reader.snapshot()); } return; } approvedNeural=model; preparing=false; preparingPlayback=false; reader.play(); }, () => {
        if(ticket!==actionSerial)return;preparing=false;preparingPlayback=false;update(reader.snapshot());setNeuralStatus('Ses çıkışı başlatılamadı. Tekrar Dinle düğmesine bas.');
      });
    } else reader.play();
  });
  stop.addEventListener('click', () => { playbackStarted=false; invalidateAction(); reader.stop(); });
  position.addEventListener('change', () => move(Number(position.value)));
  section.addEventListener('change', () => move(plan.sections[Number(section.value)]?.start ?? 0));
  prev.addEventListener('click', () => move(plan.sections[Math.max(0, sectionIndex(reader.snapshot().index) - 1)]?.start ?? 0));
  next.addEventListener('click', () => move(plan.sections[Math.min(plan.sections.length - 1, sectionIndex(reader.snapshot().index) + 1)]?.start ?? 0));
  voice.addEventListener('change', () => { invalidateAction(); reader.pause(); approvedNeural=undefined; preferredVoice = voice.value; rememberPrefs(); update(reader.snapshot()); });
  rate.addEventListener('change', () => { rememberPrefs(); if (reader.snapshot().status === 'playing') move(reader.snapshot().index); else invalidateAction(); });
  online.addEventListener('change', () => { invalidateAction(); reader.pause(); refreshVoices(); });
  preview?.addEventListener('click', () => {
    if(cancelPreview || preparing) {invalidateAction(); setNeuralStatus(''); return;}
    const model=selectedNeural(); if(!model || !neural)return;
    invalidateAction(); reader.pause(); const ticket=actionSerial; preparing=true;
    preview.textContent='Örneği durdur';setNeuralStatus('Örnek ses hazırlanıyor…');
    void neural.unlock().then(()=>{
      if(ticket!==actionSerial)return;preparing=false;
      cancelPreview=neural.start(model,'Bilgi, doğruluk ve adalet üzerine bir tefekkür dinliyorsunuz.',Number(rate.value),()=>{endPreview();setNeuralStatus('Örnek tamamlandı.');}, reason=>{endPreview();setNeuralStatus(`Örnek ses hazırlanamadı (${reason}). Cihaz sesiyle devam edebilirsin.`);}, p=>setNeuralStatus(describeNeuralProgress(p)));
    },()=>{if(ticket===actionSerial){preparing=false;endPreview();setNeuralStatus('Ses çıkışı başlatılamadı.');}});
  });
  clearModels?.addEventListener('click', () => {
    if(!neural || !window.confirm('İndirilen yapay zekâ ses modelleri bu tarayıcıdan silinsin mi?'))return;
    invalidateAction();reader.pause();void neural.clearModels().then(()=>setNeuralStatus('İndirilen ses modelleri temizlendi.'),()=>setNeuralStatus('Depolama temizlenemedi.'));
  });
  locate.addEventListener('click', () => {
    const block = plan.chunks[reader.snapshot().index]?.block;
    if (!block) return;
    centerReadingBlock(block);
  });
  follow.addEventListener('change', () => {
    if (!follow.checked) cancelFollow();
    else if (highlighted) centerReadingBlock(highlighted, true);
  });
  // Keep pause/resume and stop reachable even when automatic following moves
  // the article header offscreen. Do not pin the large settings panel.
  const onViewportChange = () => syncMini(reader.snapshot());
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(onViewportChange, {threshold:[0, .5, 1]}) : undefined;
  observer?.observe(header);
  window.addEventListener('resize', onViewportChange);
  if (!observer) window.addEventListener('scroll', onViewportChange, {passive:true});
  const saved = read(bookmarkKey);
  if (saved?.signature === plan.signature && Number.isInteger(saved.index) && saved.index > 0 && saved.index < plan.chunks.length) reader.seek(saved.index);
  nativeSynth?.addEventListener('voiceschanged', refreshVoices);
  // Some browsers deliver voice lists a little after page load.
  const voiceRetry = window.setTimeout(refreshVoices, 900);
  function onPageHide() { playbackStarted=false; invalidateAction(); reader.pause(); cancelFollow(); neural?.release(); mini.hidden=true; }
  function dispose() { onPageHide(); neural?.dispose(); clearTimeout(voiceRetry); nativeSynth?.removeEventListener('voiceschanged', refreshVoices); window.removeEventListener('pagehide', onPageHide); observer?.disconnect(); window.removeEventListener('resize', onViewportChange); window.removeEventListener('scroll', onViewportChange); }
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('astro:before-swap', dispose, { once: true });
  refreshVoices();
  controls.hidden = false; unavailable.hidden = true;
  syncMini(reader.snapshot());
}
