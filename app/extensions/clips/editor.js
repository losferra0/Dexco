'use strict';
// The clip editor, loaded in the launcher's page while Clip is installed (see clips.js there: it shares its state and
// helpers). A clip gets shorter from its start or its end and keeps only the audio tracks chosen; what is saved is
// a copy. Clips are cut on key frames (every half second), so nothing is encoded again but the mix of the chosen
// tracks.
const TRACKS = { Game: 'Gioco', Discord: 'Discord', Microphone: 'Microfono' };
const kept = () => Object.keys(TRACKS).filter((n) => cl.sound[n] && cl.on[n]);
const changed = () => cl.a > 0 || cl.b < cl.len - 0.05 || kept().length < Object.keys(cl.sound).length;
async function clipEdit(m, token) {
  try {
    const file = await L.clipsRead(m.url);
    const tracks = MP4.demux(new Uint8Array(file));
    const video = tracks.find((x) => x.kind === 'video');
    const rate = 48000, ctx = cl.ctx ??= new AudioContext({ sampleRate: rate });
    const sound = {};
    for (const x of tracks) {
      if (!TRACKS[x.name]) continue;
      sound[x.name] = await ctx.decodeAudioData(new Uint8Array(await new Blob(MP4.mux([x])).arrayBuffer()).buffer);
    }
    if (token !== cl.token) return;
    const last = video.samples[video.samples.length - 1];
    cl.tracks = tracks; cl.sound = sound;
    cl.keys = video.samples.filter((s) => s.key).map((s) => s.ts / video.scale);
    cl.len = cl.b = (last.ts + last.dur) / video.scale;
    for (const n of Object.keys(sound)) {
      cl.on[n] = true;
      cl.gains[n] = ctx.createGain(); cl.gains[n].connect(ctx.destination);
    }
    cvid.muted = Object.keys(sound).length > 0; // the tracks play instead of the file's mix
    $('clip-tracks').replaceChildren(...Object.keys(sound).map((n) => {
      const b = el('button', 'ctrack', t(TRACKS[n]));
      b.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="t-on" d="m5.5 12.5 4.5 4.5 8.5-10"/><path class="t-off" d="m7 7 10 10M17 7 7 17"/></svg>');
      b.dataset.c = 'track'; b.dataset.n = n; b.tabIndex = -1; b.setAttribute('role', 'checkbox');
      return b;
    }));
    $('clip-sound').hidden = !Object.keys(sound).length;
    $('clip-edit').classList.remove('wait');
    clipDraw(); clipControl(controls().indexOf($('clip-play')), true);
  } catch (e) { if (token !== cl.token) return; console.error('[clip] open', e); $('clip-edit').hidden = true; $('clip-note').textContent = t('Questa clip si può guardare ma non modificare.'); }
}

// The separate tracks follow the picture: started again at its time after every play and seek.
function soundStop() { for (const s of cl.playing.splice(0)) try { s.stop(); } catch { /* not started */ } }
function soundPlay() {
  soundStop();
  if (cvid.paused || cvid.seeking || !cl.ctx) return;
  cl.ctx.resume();
  for (const [n, buffer] of Object.entries(cl.sound)) {
    if (cvid.currentTime >= buffer.duration) continue;
    const s = cl.ctx.createBufferSource();
    s.buffer = buffer; s.connect(cl.gains[n]); s.start(0, cvid.currentTime);
    cl.playing.push(s);
  }
}
for (const e of ['playing', 'seeked']) cvid.addEventListener(e, soundPlay);
for (const e of ['pause', 'waiting', 'seeking', 'ended']) cvid.addEventListener(e, soundStop);
(function follow() { // the marker on the bar, and the end of the chosen part
  requestAnimationFrame(follow);
  if (!cl.tracks) return;
  $('clip-now').style.left = `${cvid.currentTime / cl.len * 100}%`;
  if (!cvid.paused && cvid.currentTime >= cl.b - 0.02) { cvid.pause(); cvid.currentTime = cl.a; }
})();

// ---------- editing ----------
const secs = (n) => `${Math.floor(n / 60)}:${(n % 60).toFixed(1).padStart(4, '0')}`;
function clipDraw() {
  const p = (x) => `${x / cl.len * 100}%`;
  $('clip-a').style.left = p(cl.a); $('clip-b').style.left = p(cl.b);
  $('clip-part').style.left = p(cl.a); $('clip-part').style.right = p(cl.len - cl.b);
  $('clip-time').textContent = `${secs(cl.a)} – ${secs(cl.b)} · ${t('{n} secondi', { n: (cl.b - cl.a).toFixed(1) })}`;
  for (const b of $('clip-tracks').children) {
    const on = !!cl.on[b.dataset.n];
    b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
    cl.gains[b.dataset.n].gain.value = on ? 1 : 0;
  }
  $('clip-save').classList.toggle('off', !changed());
}
// Start: one key frame at a time. End: half a second at a time, up to the end of the clip. Never less than a second.
function clipTrim(side, to) {
  if (side === 'a') {
    const ok = cl.keys.filter((k) => k <= cl.b - 1);
    if (ok.length) cl.a = ok.reduce((x, k) => (Math.abs(k - to) < Math.abs(x - to) ? k : x));
  } else cl.b = Math.min(cl.len, Math.max(Math.min(cl.len, cl.a + 1), to));
  cvid.pause();
  cvid.currentTime = side === 'a' ? cl.a : Math.max(cl.a, cl.b - 0.05);
  clipDraw();
}
function clipStep(side, dir) {
  sfx('step');
  if (side === 'b') return clipTrim('b', dir < 0 && cl.b === cl.len ? Math.ceil(cl.len * 2 - 1.01) / 2 : cl.b + dir / 2);
  const i = cl.keys.indexOf(cl.a);
  clipTrim('a', cl.keys[clamp(i + dir, cl.keys.length)]);
}

// A shorter copy: the picture and the separate tracks as they are, and a new mix of the chosen ones.
async function clipFile() {
  const part = (x, a, b, shift = 0) => ({ ...x, samples: x.samples.filter((s) => s.ts >= a * x.scale - shift && s.ts < b * x.scale - 0.5) });
  const video = part(cl.tracks.find((x) => x.kind === 'video'), cl.a, cl.b);
  const names = kept(), audio = (n) => cl.tracks.find((x) => x.kind === 'audio' && x.name === n);
  const cutAudio = (n) => part(audio(n), cl.a, cl.b, 512);
  if (!Object.keys(cl.sound).length) return MP4.mux([video, ...(audio('Mix') ? [cutAudio('Mix')] : [])]); // a silent clip
  if (!names.length) return MP4.mux([video]);
  const rate = 48000, total = Math.round((cl.b - cl.a) * rate), from = Math.round(cl.a * rate);
  const mix = [new Float32Array(total), new Float32Array(total)];
  for (const n of names) mix.forEach((out, c) => {
    const src = cl.sound[n].getChannelData(Math.min(c, cl.sound[n].numberOfChannels - 1));
    for (let i = 0; i < total && from + i < src.length; i++) out[i] += src[from + i];
  });
  const samples = [];
  let desc = null, failed = null;
  const enc = new AudioEncoder({
    output: (k, meta) => { if (meta?.decoderConfig?.description) desc = new Uint8Array(meta.decoderConfig.description.slice(0)); const data = new Uint8Array(k.byteLength); k.copyTo(data); samples.push({ data, dur: 1024, key: true }); },
    error: (e) => { failed = e; },
  });
  enc.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 160000 });
  for (let at = 0; at < total; at += rate) {
    const n = Math.min(rate, total - at), data = new Float32Array(n * 2);
    mix.forEach((m, c) => { for (let i = 0; i < n; i++) data[c * n + i] = Math.max(-1, Math.min(1, m[at + i])); });
    const a = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(at / rate * 1e6), data });
    enc.encode(a); a.close();
  }
  await enc.flush(); enc.close();
  if (failed) throw failed;
  return MP4.mux([video, { kind: 'audio', name: 'Mix', scale: rate, desc, samples: samples.slice(0, Math.ceil(total / 1024)) }, ...names.map(cutAudio)]);
}
async function clipSave() {
  if (cl.busy) return;
  if (!changed()) { sfx('error'); $('clip-note').textContent = t('Accorcia la clip o togli una traccia, poi salva.'); return; }
  cl.busy = true;
  sfx('ok');
  cvid.pause();
  $('clip-note').textContent = t('Salvataggio…');
  let url = null;
  try { url = await L.clipsCopy(cl.cur.url, new Uint8Array(await new Blob(await clipFile()).arrayBuffer())); } catch (e) { console.error('[clip] save', e); }
  cl.busy = false;
  if (!url) { sfx('error'); $('clip-note').textContent = t('Salvataggio non riuscito'); return; }
  sfx('clip');
  $('clip-note').textContent = t('Copia salvata: l’originale è rimasto com’era.');
  cl.i = 0;
  await clipsLoad(st.cur);
}
async function clipDelete() {
  if (cl.busy) return;
  cvid.pause();
  if (!await ask(t('Eliminare questa clip?'), t('Finisce nel Cestino di Windows: da lì la puoi recuperare.'), t('Elimina'))) return clipControl(cl.f, true);
  const url = cl.cur.url;
  cl.busy = true;
  cvid.removeAttribute('src'); cvid.load(); // a file being played can't be moved
  await wait(200);
  const ok = await L.clipsTrash(url).catch(() => false);
  cl.busy = false;
  await clipClose();
  if (ok) sfx('trash'); else toast(t('Impossibile eliminare la clip'));
  await clipsLoad(st.cur);
}

// Mouse: drag a handle, or click the bar to go there.
$('clip-bar').addEventListener('pointerdown', (e) => {
  const at = (x) => { const r = $('clip-bar').getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * cl.len; };
  const side = e.target.closest('[data-c]')?.dataset.c;
  if (!side) { cvid.currentTime = Math.max(cl.a, Math.min(cl.b - 0.05, at(e.clientX))); return; }
  $('clip-bar').setPointerCapture(e.pointerId); $('clip-bar').classList.add('drag');
  const move = (m) => clipTrim(side, side === 'b' ? Math.round(at(m.clientX) * 2) / 2 : at(m.clientX));
  $('clip-bar').addEventListener('pointermove', move);
  $('clip-bar').addEventListener('lostpointercapture', () => { $('clip-bar').removeEventListener('pointermove', move); $('clip-bar').classList.remove('drag'); }, { once: true });
});

clipEditor = {
  open: clipEdit,
  close() { soundStop(); for (const g of Object.values(cl.gains)) g.disconnect(); },
  step: clipStep,
  run(what, b) {
    if (what === 'track') { cl.on[b.dataset.n] = !cl.on[b.dataset.n]; sfx(cl.on[b.dataset.n] ? 'on' : 'off'); clipDraw(); }
    else if (what === 'save') clipSave();
    else if (what === 'del') clipDelete();
  },
};
