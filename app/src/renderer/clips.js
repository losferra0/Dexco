'use strict';
// Clips on the game page (official features 'clips' and 'medal'): the grid of the game's clips, and the player over
// it. Shares app.js's helpers and state. Cutting and deleting come with the feature 'clips': its editor.js, loaded in
// this page by featurePages(), sets clipEditor: { open(m, token), close(), step(side, dir), run(what, button) }.
let clipEditor = null;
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
const controls = () => [...$('clip').querySelectorAll('[data-c]')].filter((b) => !b.hidden && !b.closest('[hidden], .wait'));
async function clipOpen(m) {
  const token = ++cl.token;
  Object.assign(cl, { cur: m, tracks: null, on: {}, sound: {}, gains: {}, keys: [], a: 0, b: 0, len: 0, f: 0, busy: false });
  if (topView() !== 'clip') st.stack.push('clip');
  sfx('open');
  $('clip').hidden = false;
  $('clip-when').textContent = `${st.cur.title} · ${new Date(m.time).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`;
  const shot = m.type === 'shot', edit = m.own && clipEditor;
  cvid.hidden = shot; $('clip-img').hidden = !shot;
  // Its place is kept while the file is read, so the video doesn't change size halfway through.
  $('clip-edit').hidden = !edit || shot; $('clip-edit').classList.add('wait'); $('clip-sound').hidden = false; $('clip-tracks').replaceChildren(); $('clip-time').textContent = '';
  $('clip-del').hidden = !edit; $('clip-play').hidden = shot;
  $('clip-note').textContent = '';
  if (shot) { $('clip-img').src = m.url; clipControl(0, true); clipFly($('clip-img')); return; }
  cvid.muted = false; cvid.src = m.url;
  clipFly(cvid);
  clipControl(0, true);
  if (edit) await clipEditor.open(m, token);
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
  cvid.pause();
  st.stack.pop(); // the page under it takes the input at once
  clipFocus(cl.i, true);
  $('clip').classList.add('leaving');
  await media.animate(reduced ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: 'none' }, { transform: clipShift(media), opacity: 1, offset: 0.99 }, { transform: clipShift(media), opacity: 0 }], { duration: reduced ? 100 : 220, easing: E, fill: 'forwards' }).finished.catch(() => {});
  media.getAnimations().forEach((a) => a.cancel());
  $('clip').classList.remove('leaving');
  if (token !== cl.token) return; // another one was opened meanwhile
  cvid.removeAttribute('src'); cvid.load(); $('clip-img').removeAttribute('src');
  clipEditor?.close();
  Object.assign(cl, { cur: null, tracks: null, sound: {}, gains: {} });
  $('clip').hidden = true;
}

for (const e of ['play', 'pause']) cvid.addEventListener(e, () => { $('clip-play').classList.toggle('playing', !cvid.paused); $('clip-play').querySelector('span').textContent = cvid.paused ? t('Guarda') : t('Pausa'); });
function clipPlay() {
  if (cl.cur?.type !== 'clip') return;
  if (!cvid.paused) return cvid.pause();
  if (cl.tracks && (cvid.currentTime < cl.a - 0.05 || cvid.currentTime >= cl.b - 0.05)) cvid.currentTime = cl.a;
  cvid.play().catch(() => {});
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
  else if (what === 'close') clipClose();
  else clipEditor?.run(what, b);
}
function clipAct(a) {
  const b = controls()[cl.f];
  if (a === 'back') return clipClose();
  if (a === 'refresh') return clipPlay(); // X / square
  if (!b) return;
  const side = b.dataset.c === 'a' || b.dataset.c === 'b';
  if ((a === 'left' || a === 'right') && side) clipEditor?.step(b.dataset.c, a === 'left' ? -1 : 1);
  else if (a === 'left' || a === 'up') clipControl(cl.f - 1);
  else if (a === 'right' || a === 'down') clipControl(cl.f + 1);
  else if (a === 'ok') clipRun(b);
}
$('clip').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) { clipControl(controls().indexOf(b), true); if (b.dataset.c !== 'a' && b.dataset.c !== 'b') clipRun(b); } else if (e.target === cvid) clipPlay(); });
// ---------- Marketplace: the official features ----------
async function featuresLoad() {
  try { setFeatures(await L.featuresList()); } catch { /* keep what was shown */ }
  await featurePages();
  if (topView() === 'settings') drawSettings();
  if (st.cur) clipsLoad(st.cur);
}
// Installing and removing adds and drops a category: the one on screen is found again by name, not by position.
function setFeatures(list) {
  const id = topView() === 'settings' && settingCats()[sset.cat]?.id;
  st.features = list;
  if (id) sset.cat = Math.max(0, settingCats().findIndex((c) => c.id === id));
}
// The scripts an installed feature adds to this page, each one once: they stay, unused, if it is removed.
const paged = new Set();
async function featurePages() {
  for (const src of st.features.flatMap((f) => f.page || [])) {
    if (paged.has(src)) continue;
    paged.add(src);
    const s = el('script');
    s.src = src;
    await new Promise((r) => { s.onload = r; s.onerror = () => { paged.delete(src); s.remove(); r(); }; document.body.append(s); });
  }
}
const OPTIONS = { clips: 'Clip', medal: 'Clip', breaks: 'Notifiche', epic: 'Account', 'dexco-3d': 'Aspetto' }; // where an installed feature's settings are
function settingsTo(id) { sset.cat = settingCats().findIndex((c) => c.id === id); sset.row = 0; drawSettings(); }
let fresh = null; // the feature just installed, for the row's animation
let loading = null; // the feature being downloaded
async function featureSet(f, on) {
  if (loading) return;
  if (on && !await consent(t('Installare {name}?', { name: t(f.name) }), f.asks.map((k) => t(k)), t('Installa'))) return;
  if (!on && !await ask(t('Togliere {name}?', { name: t(f.name) }), [t('I file vengono eliminati dal PC: se cambi idea, li riscarichi dal Marketplace.'), t(f.leave || 'Quello che hai salvato resta dov’è.')].join(' '), t('Togli'))) return;
  loading = on ? f.id : null;
  if (on && topView() === 'settings') drawSettings();
  let failed = null;
  try { setFeatures(await L.featureSet(f.id, on)); await featurePages(); } catch (e) { failed = e; }
  loading = null;
  if (failed) {
    console.error('[features]', failed.message);
    if (topView() === 'settings') drawSettings();
    return toast(t(on ? 'Download non riuscito. Controlla la connessione e riprova.' : 'Impossibile salvare le impostazioni'));
  }
  sfx(on ? 'install' : 'trash');
  if (f.id === 'epic') st.epic = on ? await L.epicStatus().catch(() => null) : null;
  if (f.theme && on) await save({ theme: 'community', communityTheme: f.id }); // installed to be seen: put it on
  else if (f.theme && st.settings.communityTheme === f.id) await save({ communityTheme: null, ...(st.settings.theme === 'community' ? { theme: 'game' } : {}) });
  if (f.theme) await ctRefresh(); // the list of installed themes
  fresh = on ? f.id : null;
  if (topView() === 'settings') drawSettings();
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
  where: f.pending ? t('Mancano i file di questa versione: Dexco li scarica appena c’è la connessione.') : f.installed && (f.theme ? t('Installato. Per cambiare tema: Impostazioni › {where}.', { where: t(OPTIONS[f.id]) }) : OPTIONS[f.id] ? t('Installata. Le opzioni sono in Impostazioni › {where}.', { where: t(OPTIONS[f.id]) }) : t('Installata.')),
  btn: loading === f.id ? t('Download…') : f.installed || f.pending ? t('Togli') : t('Installa'), tone: f.installed || f.pending ? 'quiet' : 'go', run: () => featureSet(f, !(f.installed || f.pending)),
});
featuresLoad();
L.onFeatures?.(featuresLoad);
