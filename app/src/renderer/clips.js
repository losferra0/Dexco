'use strict';
// Clips on the game page (official feature 'clips'): the grid of the game's clips, and the player over it, where a
// clip gets shorter from its start or its end and keeps only the audio tracks chosen. What is saved is a copy.
// Shares app.js's helpers and state. Clips are cut on key frames (every half second), so nothing is encoded again
// but the mix of the chosen tracks.
const TRACKS = { Game: 'Gioco', Discord: 'Discord', Microphone: 'Microfono' };
const cl = {
  list: [], i: 0, // the grid
  cur: null, tracks: null, on: {}, // the clip open, its tracks (null: watch only), which ones are kept
  keys: [], a: 0, b: 0, len: 0, f: 0, // key frame times, start, end and length in seconds; focused control
  ctx: null, sound: {}, gains: {}, playing: [], busy: false, token: 0,
};
const hasFeature = (id) => st.features.some((f) => f.id === id && f.installed);
const canClip = () => hasFeature('clips') || hasFeature('medal'); // there are clips to show
const cvid = $('clip-video');

// ---------- grid ----------
async function clipsLoad(g) {
  const list = canClip() ? await L.clipsList(g.id).catch(() => []) : [];
  if (st.cur?.id !== g.id) return;
  cl.list = list;
  $('clip-count').textContent = list.length ? String(list.length) : '';
  $('tab-clip').hidden = !canClip();
  $('clip-empty').hidden = list.length > 0;
  $('clip-empty').textContent = t('Nessuna clip di questo gioco. Mentre giochi premi {key}, oppure apri il menu in gioco e scegli Salva clip.', { key: (hasFeature('clips') ? st.settings.clipKey : st.settings.medalClipKey) || '–' });
  $('clip-grid').replaceChildren(...list.map((m, i) => {
    const tile = el('button', 'ctile ' + m.type);
    tile.tabIndex = -1; tile.style.setProperty('--i', Math.min(i, 11));
    if (m.thumb) tile.style.backgroundImage = bgUrl(m.thumb);
    else { const v = el('video'); v.preload = 'metadata'; v.muted = true; v.src = m.url + '#t=0.5'; tile.append(v); }
    tile.append(el('small', null, (m.type === 'shot' ? t('Screenshot') + ' · ' : '') + new Date(m.time).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })));
    tile.onclick = () => { clipFocus(i, true); clipOpen(m); };
    tile.onmouseenter = () => body.dataset.input === 'mouse' && clipFocus(i, true);
    return tile;
  }));
  clipFocus(Math.min(cl.i, Math.max(0, list.length - 1)), true);
}
function clipCols() { const g = $('clip-grid').children; let n = 0; while (n < g.length && g[n].offsetTop === g[0].offsetTop) n++; return Math.max(1, n); }
function clipFocus(i, quiet) {
  const tiles = $('clip-grid').children;
  if (!tiles.length) return;
  i = clamp(i, tiles.length);
  if (!quiet && i !== cl.i) sfx('move');
  cl.i = i;
  [...tiles].forEach((x, k) => x.classList.toggle('focus', k === i));
  if (det.sec !== 'clip' || topView() !== 'detail') return;
  tiles[i].focus({ preventScroll: true });
  tiles[i].scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
}
function clipGridAct(a) {
  const c = clipCols();
  if (a === 'ok') { if (cl.list[cl.i]) clipOpen(cl.list[cl.i]); }
  else clipFocus(cl.i + ({ left: -1, right: 1, up: -c, down: c }[a] || 0));
}

// ---------- player ----------
const kept = () => Object.keys(TRACKS).filter((n) => cl.sound[n] && cl.on[n]);
const changed = () => cl.a > 0 || cl.b < cl.len - 0.05 || kept().length < Object.keys(cl.sound).length;
const controls = () => [...$('clip').querySelectorAll('[data-c]')].filter((b) => !b.hidden && !b.closest('[hidden], .wait'));
async function clipOpen(m) {
  const token = ++cl.token;
  Object.assign(cl, { cur: m, tracks: null, on: {}, sound: {}, gains: {}, keys: [], a: 0, b: 0, len: 0, f: 0, busy: false });
  if (topView() !== 'clip') st.stack.push('clip');
  sfx('open');
  $('clip').hidden = false;
  $('clip-when').textContent = `${st.cur.title} · ${new Date(m.time).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`;
  const shot = m.type === 'shot';
  cvid.hidden = shot; $('clip-img').hidden = !shot;
  // Its place is kept while the file is read, so the video doesn't change size halfway through.
  $('clip-edit').hidden = !m.own || shot; $('clip-edit').classList.add('wait'); $('clip-sound').hidden = false; $('clip-tracks').replaceChildren(); $('clip-time').textContent = '';
  $('clip-del').hidden = !m.own; $('clip-play').hidden = shot;
  $('clip-note').textContent = '';
  if (shot) { $('clip-img').src = m.url; clipControl(0, true); clipFly($('clip-img')); return; }
  cvid.muted = false; cvid.src = m.url;
  clipFly(cvid);
  clipControl(0, true);
  if (m.own) {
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
  if (token === cl.token) cvid.play().catch(() => {});
}
// The clip grows out of its tile and goes back into it, so it is clear where it came from.
const clipTile = () => $('clip-grid').children[cl.i]?.getBoundingClientRect();
function clipShift(media) {
  const a = clipTile(), b = media.getBoundingClientRect();
  return a && b.width ? `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width})` : 'none';
}
async function clipFly(media) {
  const token = cl.token;
  media.style.opacity = 0;
  await Promise.race([new Promise((r) => media.addEventListener(media === cvid ? 'loadeddata' : 'load', r, { once: true })), wait(400)]);
  media.style.opacity = '';
  if (token !== cl.token) return;
  if (reduced) media.animate([{ opacity: 0 }, { opacity: 1 }], 150);
  else media.animate([{ transform: clipShift(media) }, { transform: 'none' }], { duration: 380, easing: E });
}
async function clipClose() {
  if (cl.busy) return;
  cl.token++;
  const token = cl.token, media = cvid.hidden ? $('clip-img') : cvid;
  sfx('close');
  cvid.pause(); soundStop();
  st.stack.pop(); // the page under it takes the input at once
  clipFocus(cl.i, true);
  $('clip').classList.add('leaving');
  await media.animate(reduced ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: 'none' }, { transform: clipShift(media), opacity: 1, offset: 0.99 }, { transform: clipShift(media), opacity: 0 }], { duration: reduced ? 100 : 220, easing: E, fill: 'forwards' }).finished.catch(() => {});
  media.getAnimations().forEach((a) => a.cancel());
  $('clip').classList.remove('leaving');
  if (token !== cl.token) return; // another one was opened meanwhile
  cvid.removeAttribute('src'); cvid.load(); $('clip-img').removeAttribute('src');
  for (const g of Object.values(cl.gains)) g.disconnect();
  Object.assign(cl, { cur: null, tracks: null, sound: {}, gains: {} });
  $('clip').hidden = true;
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
for (const e of ['play', 'pause']) cvid.addEventListener(e, () => { $('clip-play').classList.toggle('playing', !cvid.paused); $('clip-play').querySelector('span').textContent = cvid.paused ? t('Guarda') : t('Pausa'); });
(function follow() { // the marker on the bar, and the end of the chosen part
  requestAnimationFrame(follow);
  if (!cl.tracks) return;
  $('clip-now').style.left = `${cvid.currentTime / cl.len * 100}%`;
  if (!cvid.paused && cvid.currentTime >= cl.b - 0.02) { cvid.pause(); cvid.currentTime = cl.a; }
})();
function clipPlay() {
  if (cl.cur?.type !== 'clip') return;
  if (!cvid.paused) return cvid.pause();
  if (cl.tracks && (cvid.currentTime < cl.a - 0.05 || cvid.currentTime >= cl.b - 0.05)) cvid.currentTime = cl.a;
  cvid.play().catch(() => {});
}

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

// ---------- controls ----------
function clipControl(i, quiet) {
  const list = controls();
  i = clamp(i, list.length);
  if (!quiet && i !== cl.f) sfx('move');
  cl.f = i;
  list.forEach((b, k) => b.classList.toggle('focus', k === i));
  list[i]?.focus({ preventScroll: true });
}
function clipRun(b) {
  const what = b.dataset.c;
  if (what === 'play' || what === 'a' || what === 'b') { sfx('ok'); clipPlay(); }
  else if (what === 'track') { cl.on[b.dataset.n] = !cl.on[b.dataset.n]; sfx(cl.on[b.dataset.n] ? 'on' : 'off'); clipDraw(); }
  else if (what === 'save') clipSave();
  else if (what === 'del') clipDelete();
  else if (what === 'close') clipClose();
}
function clipAct(a) {
  const b = controls()[cl.f];
  if (a === 'back') return clipClose();
  if (a === 'refresh') return clipPlay(); // X / square
  if (!b) return;
  const side = b.dataset.c === 'a' || b.dataset.c === 'b';
  if ((a === 'left' || a === 'right') && side) clipStep(b.dataset.c, a === 'left' ? -1 : 1);
  else if (a === 'left' || a === 'up') clipControl(cl.f - 1);
  else if (a === 'right' || a === 'down') clipControl(cl.f + 1);
  else if (a === 'ok') clipRun(b);
}
$('clip').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) { clipControl(controls().indexOf(b), true); if (b.dataset.c !== 'a' && b.dataset.c !== 'b') clipRun(b); } else if (e.target === cvid) clipPlay(); });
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

// ---------- Marketplace: the official features ----------
async function featuresLoad() {
  try { st.features = await L.featuresList(); } catch { /* keep what was shown */ }
  if (topView() === 'settings') drawSettings();
}
const OPTIONS = { clips: 'Clip', medal: 'Clip', breaks: 'Notifiche', epic: 'Account', 'dexco-3d': 'Aspetto' }; // where an installed feature's settings are
let fresh = null; // the feature just installed, for the row's animation
// Installing and removing adds and drops a category: the one on screen is found again by name, not by position.
function settingsTo(id) { sset.cat = settingCats().findIndex((c) => c.id === id); sset.row = 0; drawSettings(); }
async function featureSet(f, on) {
  if (on && !await consent(t('Installare {name}?', { name: t(f.name) }), f.asks.map((k) => t(k)), t('Installa'))) return;
  if (!on && !await ask(t('Togliere {name}?', { name: t(f.name) }), t(f.leave || 'Dexco smette di usarla subito. I file che hai già salvato restano dove sono.'), t('Togli'))) return;
  const row = sset.row;
  try { st.features = await L.featureSet(f.id, on); } catch { toast(t('Impossibile salvare le impostazioni')); return; }
  sfx(on ? 'install' : 'trash');
  if (f.id === 'epic') st.epic = on ? await L.epicStatus().catch(() => null) : null;
  if (f.theme && on) await save({ theme: 'community', communityTheme: f.id }); // installed to be seen: put it on
  else if (f.theme && st.settings.communityTheme === f.id) await save({ communityTheme: null, ...(st.settings.theme === 'community' ? { theme: 'game' } : {}) });
  fresh = on ? f.id : null;
  if (topView() === 'settings') { settingsTo('market'); sset.row = row; drawSettings(); }
  fresh = null;
  if (!st.cur) return;
  if (det.sec === 'clip' && !canClip()) showSection('play', true);
  clipsLoad(st.cur);
  if (f.id === 'epic' && st.cur.source === 'epic') loadAch(st.cur);
}
const marketRows = () => [
  { type: 'choice', label: t('Mostra'), value: sset.market, options: [['all', t('Tutti')], ['themes', t('Temi')], ['ext', t('Estensioni')]], set: (v) => { sset.market = v; drawSettings(); } },
  ...st.features.filter((f) => sset.market === 'all' || !!f.theme === (sset.market === 'themes')).map(featureRow),
];
const featureRow = (f) => ({
  type: 'action', verified: true, icon: f.id, fresh: fresh === f.id, label: t(f.name), desc: t(f.desc),
  where: f.installed && (f.theme ? t('Installato. Per cambiare tema: Impostazioni › {where}.', { where: t(OPTIONS[f.id]) }) : OPTIONS[f.id] ? t('Installata. Le opzioni sono in Impostazioni › {where}.', { where: t(OPTIONS[f.id]) }) : t('Installata.')),
  btn: f.installed ? t('Togli') : t('Installa'), tone: f.installed ? 'quiet' : 'go', run: () => featureSet(f, !f.installed),
});
featuresLoad();
