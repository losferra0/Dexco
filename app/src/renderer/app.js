'use strict';
const $ = (id) => document.getElementById(id);
const L = window.launcher;
const body = document.body;
const sysReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let reduced = sysReduced; // or Settings > Aspetto > Animazioni: Ridotte
const E = 'cubic-bezier(.2, .8, .2, 1)'; // shared easing

const st = {
  games: [], home: [], lib: [], query: '',
  showAll: false,
  stack: ['main'], // open views, last on top: main | library | detail | settings
  hIdx: 0, lIdx: 0, cur: null, focusId: null,
  busy: false, launching: false, searching: false,
  filter: localStorage.getItem('libFilter') || 'all',
  playing: null, // { id, title } of the game left running while the launcher is in front
  ask: null,
  settings: {},
  panels: [], // integration panels: [{ id, title, badge }]
  panel: null, // id of the panel page open
  top: -1, // focused panel button in the home header (controller), -1 when on the row
  features: [], // official ones: [{ id, name, desc, asks, installed }]
  comm: { ints: [], api: {} }, // Settings › Community: integrations and the local endpoint
};
const topView = () => st.stack[st.stack.length - 1];
const VIEW_EL = { main: 'home', library: 'library', detail: 'detail', panel: 'panel' };

// ---------- helpers ----------
function hue(str) { let h = 0; for (const c of str) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 360; }
const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
function relTime(iso) {
  const s = (new Date(iso) - Date.now()) / 1000;
  if (!isFinite(s)) return '';
  for (const [u, n] of [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), u);
  }
  return t('adesso');
}
function playtime(m) {
  if (m < 60) return t('{n} min', { n: m });
  const n = (m / 60).toLocaleString(locale(), { maximumFractionDigits: m < 600 ? 1 : 0 });
  return t(n === '1' ? '{n} ora' : '{n} ore', { n });
}
const lastTs = (g) => Date.parse(g.stats?.lastPlayed) || 0;
const clamp = (i, n) => Math.max(0, Math.min(n - 1, i));
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function bgUrl(u) { return `url("${u.replace(/\\/g, '/').replace(/"/g, '%22')}")`; }
let toastT;
function toast(msg, sound = 'error') { sfx(sound); const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4500); }

// ---------- data ----------
// Home: installed games (all owned ones only if the setting says so). Library: every owned game, filterable.
const libPool = () => {
  const hidden = st.settings.hiddenStores || [];
  return st.games.filter((g) => !hidden.includes(g.source));
};
const pool = () => libPool().filter((g) => st.showAll || g.installed);
const byId = (id) => st.games.find((g) => g.id === id);
function setGames(games) {
  st.games = Array.isArray(games) ? games : [];
  const id = st.focusId;
  renderHome();
  // Home focuses one of its own games: the page over it keeps the one it was on.
  if (st.stack.includes('library') || st.stack.includes('detail')) st.focusId = id;
  if (st.stack.includes('library')) renderLibrary();
  const g = st.stack.includes('detail') && byId(st.cur?.id);
  if (g) { st.cur = g; fillInfo(g, 'detail'); playLabel(); theme(g); }
}

const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.8l2.5 5.2 5.7.7-4.2 3.9 1.1 5.6L12 16.4l-5.1 2.8 1.1-5.6-4.2-3.9 5.7-.7z" fill="currentColor"/></svg>';
const isFav = (g) => (st.settings.favorites || []).includes(g.id);
function card(g) {
  const c = el('div', 'card' + (g.installed ? '' : ' off') + (st.playing?.id === g.id ? ' playing' : ''));
  if (isFav(g)) { const s = el('span', 'star'); s.innerHTML = STAR; s.title = t('Preferito'); c.append(s); }
  c.tabIndex = -1; c.setAttribute('role', 'option'); c.setAttribute('aria-label', g.title);
  c.dataset.id = g.id;
  const q = el('span', 'quick', '▶'); q.title = t('Gioca'); c.append(q);
  c.style.setProperty('--h', hue(g.title));
  c.append(el('div', 'fb', g.title));
  // Cover first; without one, the backdrop or icon cropped, with the title over it; at the end the gradient.
  const srcs = [g.images?.cover, g.images?.hero, g.images?.icon].filter(Boolean);
  if (srcs.length) {
    const img = el('img'); img.loading = 'lazy'; img.decoding = 'async'; img.alt = '';
    let k = 0;
    const set = () => { img.src = srcs[k]; c.classList.toggle('alt', k > 0); };
    img.onerror = () => { if (++k < srcs.length) set(); else { img.remove(); c.classList.remove('alt'); } };
    set();
    c.append(img);
  }
  return c;
}

// ---------- home: recent games + library tile ----------
function renderHome() {
  const p = pool();
  const run = (g) => (st.playing?.id === g.id ? 1 : 0); // the game still running comes first
  st.home = [...p].sort((a, b) => run(b) - run(a) || lastTs(b) - lastTs(a) || a.title.localeCompare(b.title)).slice(0, Number(st.settings.homeCount) || 5);
  const tile = el('button', 'card lib');
  tile.tabIndex = -1; tile.dataset.lib = '1';
  tile.append(el('span', 'lib-icon'), el('b', null, t('Libreria')), el('small', null, t('{n} giochi', { n: libPool().length })));
  $('row').replaceChildren(...st.home.map(card), tile);
  for (const g of st.home) { // backdrops and logos ready before focus
    paletteOf(g);
    for (const u of [g.images?.hero || g.images?.cover, g.images?.logo]) if (u) new Image().src = u;
    isBright(g.images?.hero || g.images?.cover);
  }
  [...$('row').children].forEach((c, i) => c.style.setProperty('--i', i));
  $('empty').hidden = p.length > 0;
  $('empty').textContent = t('Nessun gioco trovato… Installa giochi da Steam, Epic, EA, Ubisoft o Xbox, poi premi Aggiorna.');
  const i = st.home.findIndex((g) => g.id === st.focusId);
  homeFocus(i >= 0 ? i : Math.min(st.hIdx, st.home.length), true);
}

function homeFocus(i, instant) {
  if (st.top >= 0) topFocus(-1);
  const items = $('row').children;
  i = clamp(i, items.length);
  if (!instant && i !== st.hIdx) sfx('move');
  items[st.hIdx]?.classList.remove('focus');
  st.hIdx = i;
  items[i].classList.add('focus');
  if (topView() === 'main') items[i].focus({ preventScroll: true });
  rowScroll(items[i], instant);
  const g = st.home[i];
  if (g) { const moved = st.focusId !== g.id; st.focusId = g.id; if (moved || instant) showHero(g, moved); }
  else if (st.focusId !== null || instant) { st.focusId = null; showLibHero(); }
}

// Rows longer than the screen slide so the focused card (and a bit of the next one) stays visible.
// `translate` leaves `transform` free for the page transitions.
let rowX = 0;
function rowScroll(card, instant) {
  const row = $('row'), pad = parseFloat(getComputedStyle(row).paddingLeft), vw = row.clientWidth;
  const last = row.lastElementChild, peek = card.offsetWidth * 0.35, max = Math.max(0, last.offsetLeft + last.offsetWidth + pad - vw);
  const left = card.offsetLeft - pad - (card.previousElementSibling ? peek : 0);
  const right = card.offsetLeft + card.offsetWidth + pad + (card.nextElementSibling ? peek : 0) - vw;
  rowX = Math.min(max, Math.max(0, Math.min(Math.max(rowX, right), left)));
  if (instant) { row.style.transition = 'none'; requestAnimationFrame(() => { row.style.transition = ''; }); }
  row.style.translate = `${-rowX}px 0`;
}

function showHero(g, animate) {
  fillInfo(g, 'hero');
  bump($('hero'), animate);
  theme(g);
  homeBg(st.settings.homeBg === false ? null : g.images?.hero || g.images?.cover);
}
function showLibHero() {
  homeBg(null);
  $('hero-title').dataset.want = ''; $('hero-title').textContent = t('Libreria');
  const s = el('span', null, ' ' + t('giochi')); s.prepend(el('b', null, String(libPool().length)));
  $('hero-stats').replaceChildren(s);
  bump($('hero'), true);
}
// Art too light for the text over it: .bright outlines the text and backs the clock and buttons (styles.css). Cached in main.
const isBright = (url) => (url ? L.palette(url).then((p) => !!p?.bright, () => false) : Promise.resolve(false));
// Home backdrop: the focused game's art, cross-faded once loaded (no flash of an empty layer).
let homeBgUrl;
// Layers add up (plus-lighter, see #home-bg): an old layer fading out while the new one fades in, both
// linear over the same time, always sum to one full image. No dip, and no trace of the previous game
// left in the dark fade at the bottom. A layer still fading starts from where it is.
const BG_FADE = 320;
function fadeOut(layer) {
  const from = Number(getComputedStyle(layer).opacity);
  layer.getAnimations().forEach((a) => a.cancel());
  layer.animate([{ opacity: from }, { opacity: 0 }], { duration: reduced ? 0 : BG_FADE * from, fill: 'forwards' }).finished.then(() => layer.remove(), () => {});
}
function homeBg(url) {
  if (url === homeBgUrl) return;
  homeBgUrl = url;
  const box = $('home-bg');
  if (!url) { [...box.children].forEach(fadeOut); return; }
  const im = new Image();
  im.onload = async () => {
    const bright = await isBright(url);
    if (homeBgUrl !== url) return;
    const old = [...box.children];
    const layer = el('div', 'hbg' + (bright ? ' bright' : ''));
    layer.style.backgroundImage = bgUrl(url);
    box.append(layer);
    old.forEach(fadeOut);
    layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduced ? 0 : BG_FADE, fill: 'both' })
      .finished.then(() => { layer.getAnimations().forEach((a) => a.cancel()); }, () => {});
  };
  im.onerror = () => { if (homeBgUrl === url) [...box.children].forEach(fadeOut); };
  im.src = url;
}
function bump(e, animate) {
  if (animate && !reduced) e.animate([{ opacity: 0, transform: 'translateY(.5rem)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
}

// Title (logo image when present) and stats; shared by the hero and the game page.
function fillInfo(g, p) {
  const tEl = $(p + '-title');
  tEl.dataset.want = g.id;
  if (g.images?.logo) {
    // Swapped in once decoded (preloaded for home games): no frame with an empty title while scrolling.
    const im = el('img'); im.src = g.images.logo; im.alt = g.title;
    im.decode().then(() => { if (tEl.dataset.want === g.id) tEl.replaceChildren(im); },
      () => { if (tEl.dataset.want === g.id) tEl.textContent = g.title; });
  } else tEl.textContent = g.title;
  const s = g.stats || {}, stats = [];
  const stat = (value, label) => { const d = el('span', null, ' ' + label); d.prepend(el('b', null, value)); stats.push(d); };
  if (s.playtimeMinutes > 0) stat(playtime(s.playtimeMinutes), t('giocate'));
  if (s.lastPlayed && lastTs(g)) stat(relTime(s.lastPlayed), '');
  const a = s.achievements;
  if (a?.total > 0) stat(`${a.unlocked}/${a.total}`, t('obiettivi'));
  if (!g.installed) stats.push(el('span', null, t('Non installato')));
  $(p + '-stats').replaceChildren(...stats);
}

// Theme from the game's artwork colors (computed in main, cached); title hash as fallback.
// Palettes are fetched ahead for the games on screen, so scrolling recolors at once.
const palettes = new Map();
function paletteOf(g) {
  const url = g.images?.cover || g.images?.hero || g.images?.icon, key = url || g.id; // the art may arrive later
  if (!palettes.has(key)) {
    palettes.set(key, (url ? L.palette(url).catch(() => null) : Promise.resolve(null))
      .then((p) => { if (!p) palettes.delete(key); return p; }) // offline: asked again
      .then((p) => p || { accent: `hsl(${hue(g.title)} 60% 62%)`, bg: `hsl(${hue(g.title)} 25% 8%)` }));
  }
  return palettes.get(key);
}
// Community themes (folders in themes\<id>): the list comes from main, the CSS is applied by communityTheme.js.
let ctPkgs = [];
const ctRefresh = () => L.themesList?.().then((l) => { ctPkgs = l; applySettings(); }).catch(() => {});
// True when the chosen community theme brings its own colors: they come from its CSS, not from the game.
function ctFixed() {
  const s = st.settings;
  if (s.theme !== 'community' || !s.communityTheme) return false;
  return ctPkgs.find((p) => p.id === s.communityTheme && p.ok)?.manifest?.colors?.mode === 'fixed';
}
let themeWant = null;
async function theme(g) {
  if (st.settings.theme === 'fixed' || ctFixed()) return; // Settings > Aspetto > Tema: Fisso / community with fixed colors
  themeWant = g.id;
  const p = await paletteOf(g);
  if (themeWant !== g.id || ctFixed()) return;
  body.style.setProperty('--accent', p.accent);
  body.style.setProperty('--bg', p.bg);
}

// ---------- library: every game in a grid ----------
// Filter chips: all, installed (when some owned games are not), favorites, then one per store present.
const STORES = { steam: 'Steam', epic: 'Epic', xbox: 'Xbox', ea: 'EA', ubisoft: 'Ubisoft', manual: t('Aggiunti') };
function filters() {
  const f = [['all', t('Tutti')]];
  if (libPool().some((g) => !g.installed)) f.push(['installed', t('Installati')]);
  f.push(['fav', t('Preferiti')]);
  for (const [k, v] of Object.entries(STORES)) if (libPool().some((g) => g.source === k)) f.push([k, v]);
  return f;
}
const FILTER = { all: () => true, fav: isFav, installed: (g) => g.installed };
// Library order: [setting value, label, compare] (ties alphabetical).
const ach = (g) => g.stats?.achievements || {};
const SORTS = [
  ['az', 'A–Z', null],
  ['recent', t('Giocati di recente'), (a, b) => lastTs(b) - lastTs(a)],
  ['time', t('Più giocati'), (a, b) => (b.stats?.playtimeMinutes || 0) - (a.stats?.playtimeMinutes || 0)],
  ['ach', t('Più obiettivi'), (a, b) => (ach(b).unlocked || 0) - (ach(a).unlocked || 0)],
  ['done', t('Completamento'), (a, b) => (ach(b).total ? ach(b).unlocked / ach(b).total : -1) - (ach(a).total ? ach(a).unlocked / ach(a).total : -1)],
];
function cycleSort(dir) {
  const i = Math.max(0, SORTS.findIndex(([k]) => k === st.settings.sort));
  sfx('tab');
  save({ sort: SORTS[(i + dir + SORTS.length) % SORTS.length][0] });
}
$('lib-sort').onclick = () => cycleSort(1);
function setFilter(id) {
  st.filter = id;
  localStorage.setItem('libFilter', id);
  renderLibrary();
}
function renderLibrary() {
  const q = st.query.toLowerCase();
  const f = filters();
  if (!f.some(([k]) => k === st.filter)) st.filter = 'all';
  $('lib-chips').replaceChildren(...f.map(([k, v]) => {
    const b = el('button', k === st.filter ? 'on' : '', v);
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(k === st.filter));
    b.onclick = () => { if (k !== st.filter) { sfx('tab'); setFilter(k); } };
    return b;
  }));
  const keep = FILTER[st.filter] || ((g) => g.source === st.filter);
  const order = SORTS.find(([k]) => k === st.settings.sort)?.[2];
  $('lib-sort-label').textContent = (SORTS.find(([k]) => k === st.settings.sort) || SORTS[0])[1];
  st.lib = libPool().filter((g) => keep(g) && (!q || g.title.toLowerCase().includes(q)));
  if (order) st.lib.sort((a, b) => order(a, b) || a.title.localeCompare(b.title));
  $('lib-count').textContent = st.lib.length === 1 ? t('1 gioco') : t('{n} giochi', { n: st.lib.length });
  $('grid').replaceChildren(...st.lib.map(card));
  st.lib.forEach(paletteOf);
  $('lib-empty').hidden = st.lib.length > 0;
  $('lib-empty').textContent = q ? t('Nessun risultato per "{q}".', { q: st.query }) : st.filter === 'fav' ? t('Nessun preferito: aggiungili dalla pagina del gioco.') : t('Nessun gioco.');
  const i = st.lib.findIndex((g) => g.id === st.focusId);
  libFocus(i >= 0 ? i : 0, true);
}
function cols() {
  const g = $('grid').children; let n = 0;
  while (n < g.length && g[n].offsetTop === g[0].offsetTop) n++;
  return Math.max(1, n);
}
function libFocus(i, instant) {
  const items = $('grid').children;
  if (!items.length) { $('lib-focus').textContent = ''; return; }
  i = clamp(i, items.length);
  if (!instant && i !== st.lIdx) sfx('move');
  items[st.lIdx]?.classList.remove('focus');
  st.lIdx = i;
  const c = items[i], g = st.lib[i];
  c.classList.add('focus');
  if (topView() === 'library' && !st.searching) c.focus({ preventScroll: true });
  c.scrollIntoView({ block: 'nearest', behavior: instant || reduced ? 'auto' : 'smooth' });
  st.focusId = g.id;
  $('lib-focus').textContent = g.title;
  theme(g);
}

// ---------- view stack + transitions ----------
// Home and game page share the same backdrop, so it stays still: the content of the view below slides away,
// the game title glides from the home hero to the banner, and the page's own controls rise in.
// Closing plays the same animations backwards, a bit faster.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function rise(page, delay = 220) {
  return [...page.querySelectorAll('[data-rise]:not([hidden])')].map((e, i) => e.animate(
    [{ opacity: 0, transform: 'translateY(1.5rem)' }, { opacity: 1, transform: 'none' }],
    { duration: 420, delay: delay + i * 60, easing: E, fill: 'both' }));
}
// Translate+scale that puts element b where a is (bottom-left anchored, as #detail-title's transform-origin).
function flipFrom(a, b) {
  const s = a.height && b.height ? a.height / b.height : 1;
  return `translate(${a.left - b.left}px, ${a.bottom - b.bottom}px) scale(${s})`;
}
const decoded = (url) => (url ? new Promise((r) => { const i = new Image(); i.onload = i.onerror = r; i.src = url; }).then(() => {}) : null);
async function transition(page, under, opening) {
  if (reduced) return () => {};
  const toDetail = page.id === 'detail';
  const heroT = $('hero-title'), detT = $('detail-title');
  // Home -> game page: same backdrop in the same place, so the page goes in with a transparent background and
  // only what differs moves. Not from the shrunken achievements banner.
  const glide = toDetail && under.id === 'home' && !$('detail').classList.contains('in-ach');
  // Wait for the art and logos before the first frame (the page is laid out but not painted meanwhile).
  if (opening) page.style.visibility = 'hidden';
  const bg = getComputedStyle($('detail-bg')).backgroundImage.match(/url\("(.*)"\)/)?.[1]; // the address may have parentheses: Program Files (x86)
  await Promise.race([Promise.all([
    toDetail && decoded(bg),
    ...(glide ? [detT, heroT].map((t) => t.querySelector('img')?.decode().catch(() => {})) : []),
  ]), wait(250)]);
  const outgoing = under.id === 'home'
    ? [...under.querySelectorAll(glide ? '.top, #hero-stats, .row-label, #row, #empty' : '.top, main > *')]
    : [...under.querySelectorAll('[data-rise]')]; // library: header, filters, grid
  const anims = [
    ...outgoing.map((e, i) => e.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(2.5rem)' }],
      { duration: 380, delay: i * 30, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'both' })),
    ...rise(page, 260),
  ];
  if (glide) {
    page.style.background = 'transparent'; // identical to home's: home shows through until its content is gone
    // Same art in the same place twice: the two masked fades would add up and the dark fade at the bottom
    // would go lighter until the end. Only the page's copy is shown meanwhile.
    $('home-bg').style.visibility = 'hidden';
    anims.push(detT.animate([{ transform: flipFrom(heroT.getBoundingClientRect(), detT.getBoundingClientRect()) }, { transform: 'none' }],
      { duration: 650, easing: 'cubic-bezier(.6, 0, .2, 1)', fill: 'both' }));
    anims.push(heroT.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 650, fill: 'both' })); // the moving copy replaces it
  } else {
    anims.push(page.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out', fill: 'both' }));
    if (toDetail) anims.push(detT.animate([{ opacity: 0, transform: 'translateY(1.5rem)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: 160, easing: E, fill: 'both' }));
  }
  // reverse() leaves the new rate pending, so reading playbackRate there gives the old one: set it explicitly.
  // Mouse and keyboard get snappier transitions than the couch (controller) UI.
  const rate = (opening ? 1 : 1.35) * (body.dataset.input === 'pad' ? 1 : 1.3);
  for (const a of anims) { if (!opening) a.reverse(); a.updatePlaybackRate(opening ? rate : -rate); }
  page.style.visibility = '';
  // Timeout: animations stall while the window is hidden, and input must not stay blocked.
  await Promise.race([Promise.all(anims.map((a) => a.finished.catch(() => {}))), wait(1500)]);
  return () => { for (const a of anims) a.cancel(); page.style.background = ''; $('home-bg').style.visibility = ''; };
}

async function openView(view) {
  if (st.busy) return;
  const under = $(VIEW_EL[topView()]), page = $(VIEW_EL[view]);
  st.stack.push(view);
  sfx('open');
  page.hidden = false;
  st.busy = true;
  (await transition(page, under, true))();
  st.busy = false;
}

async function back() {
  if (st.busy || st.launching || st.stack.length < 2) return;
  if (topView() === 'settings') return closeSettings();
  sfx('close');
  const view = st.stack.pop();
  if (view === 'panel') { L.panelHide?.(); st.panel = null; } // a native view: it can't take part in the animation
  const page = $(VIEW_EL[view]), under = $(VIEW_EL[topView()]);
  if (topView() === 'main') homeFocus(st.hIdx, true); else if (topView() === 'library') libFocus(st.lIdx, true);
  st.busy = true;
  const done = await transition(page, under, false);
  page.hidden = true;
  done();
  st.busy = false;
  if (view === 'library') closeSearch(true, true);
}

// ---------- library open ----------
function openLibrary() {
  st.query = ''; $('search').value = '';
  $('library').hidden = false; // lay out before measuring columns / focus
  renderLibrary();
  $('grid-wrap').scrollTop = 0;
  libFocus(Math.max(0, st.lib.findIndex((g) => g.id === st.focusId)), true);
  openView('library');
}

// ---------- game page ----------
const det = { sec: 'play', i: 0 };
async function openDetail(g) {
  if (!g || st.busy) return;
  st.cur = g;
  st.focusId = g.id;
  fillInfo(g, 'detail');
  theme(g);
  const url = g.images?.hero || g.images?.cover;
  $('detail-bg').style.backgroundImage = url ? bgUrl(url) : 'linear-gradient(160deg, color-mix(in srgb, var(--accent) 45%, var(--bg)), var(--bg))';
  $('detail-bg').classList.remove('bright');
  isBright(url).then((b) => { if (st.cur === g) $('detail-bg').classList.toggle('bright', b); });
  playLabel();
  favLabel();
  $('ach-count').textContent = '';
  $('ach-list').replaceChildren(el('p', 'ach-empty', t('Caricamento obiettivi…')));
  cl.i = 0; $('tab-clip').hidden = !canClip(); clipsLoad(g);
  showSection('play', true);
  const shown = openView('detail');
  loadAch(g); // may need the network: not waited for
  await shown;
  if (topView() === 'detail' && det.sec === 'play') $('detail-play').focus({ preventScroll: true });
}
async function loadAch(g) {
  let list = [];
  try { list = (await L.gameDetails(g.id))?.achievements || []; } catch { /* shown as none */ }
  if (st.cur?.id === g.id) drawAchievements(list);
}
function drawAchievements(list) {
  // Unlocked first (newest first), then locked in game order.
  list = [...list.filter((a) => a.unlocked).sort((a, b) => (b.unlockedAt || '').localeCompare(a.unlockedAt || '')), ...list.filter((a) => !a.unlocked)];
  $('ach-count').textContent = list.length ? `${list.filter((a) => a.unlocked).length}/${list.length}` : '';
  if (!list.length) { $('ach-list').replaceChildren(el('p', 'ach-empty', st.cur.source === 'epic' && !hasFeature('epic') ? t('Per gli obiettivi Epic installa “Obiettivi Epic” dal Marketplace.') : t('Nessun obiettivo disponibile per questo gioco.'))); return; }
  $('ach-list').replaceChildren(...list.map((a, i) => {
    const r = el('div', 'ach' + (a.unlocked ? '' : ' locked') + (a.hidden && !a.unlocked ? ' secret' : ''));
    r.tabIndex = -1;
    if (a.icon) { const im = el('img'); im.loading = 'lazy'; im.alt = ''; im.src = a.icon; im.onerror = () => im.replaceWith(el('div', 'ico')); r.append(im); } else r.append(el('div', 'ico'));
    const box = el('div'); box.append(el('b', null, a.name));
    box.append(el('p', null, a.description || (a.hidden ? t('Obiettivo segreto') : '')));
    if (a.unlockedAt) box.append(el('small', null, t('Sbloccato il {date}', { date: new Date(a.unlockedAt).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }) })));
    r.append(box);
    r.onmouseenter = () => body.dataset.input === 'mouse' && setAchFocus(i);
    return r;
  }));
  if (det.sec === 'ach') setAchFocus(0);
}
// Sections of the game page, switched with LB/RB (Tab on keyboard).
function showSection(sec, quiet) {
  det.sec = sec;
  $('detail').classList.toggle('in-ach', sec !== 'play');
  for (const b of $('detail-tabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.sec === sec);
  $('sec-play').hidden = sec !== 'play';
  $('sec-ach').hidden = sec !== 'ach';
  $('sec-clip').hidden = sec !== 'clip';
  for (const x of [$('sec-play'), $('sec-ach'), $('sec-clip')]) x.classList.toggle('enter', !quiet); // page open animates them itself
  if (sec === 'play') { $('detail-play').classList.add('focus'); if (!quiet) $('detail-play').focus({ preventScroll: true }); }
  else if (sec === 'clip') clipFocus(cl.i, true);
  else { $('sec-ach').scrollTop = 0; setAchFocus(0); }
}
function setAchFocus(i) {
  const items = $('ach-list').querySelectorAll('.ach');
  if (!items.length) return;
  i = clamp(i, items.length);
  if (i !== det.i && det.sec === 'ach') sfx('move');
  det.i = i;
  items.forEach((x, k) => x.classList.toggle('focus', k === det.i));
  items[det.i].focus({ preventScroll: true });
  items[det.i].scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
}
$('detail-play').onclick = () => launch();
for (const b of $('detail-tabs').querySelectorAll('button')) b.onclick = () => { if (det.sec !== b.dataset.sec) sfx('tab'); showSection(b.dataset.sec); };
for (const b of document.querySelectorAll('.page .back')) b.onclick = () => back();
$('launch-cancel').onclick = () => cancelLaunch();

function favLabel() {
  const g = st.cur, on = !!g && isFav(g);
  $('detail-fav').setAttribute('aria-pressed', String(on));
  $('detail-fav').querySelector('span').textContent = on ? t('Nei preferiti') : t('Aggiungi ai preferiti');
}
async function toggleFav() {
  const g = st.cur;
  if (!g) return;
  const favs = new Set(st.settings.favorites || []);
  if (favs.has(g.id)) favs.delete(g.id); else favs.add(g.id);
  st.settings.favorites = [...favs];
  sfx(favs.has(g.id) ? 'fav' : 'off');
  favLabel();
  $('detail-fav').classList.add('pop'); setTimeout(() => $('detail-fav').classList.remove('pop'), 250);
  try { st.settings = await L.setSettings({ favorites: st.settings.favorites }); } catch { toast(t('Impossibile salvare i preferiti')); }
  setGames(st.games); // stars on the cards
}
$('detail-fav').onclick = () => toggleFav();
function playLabel() {
  const g = st.cur;
  if (g) $('detail-play').textContent = st.playing?.id === g.id ? t('▶ Riprendi') : g.installed ? t('▶ Gioca') : t('▶ Installa / Gioca');
}

// Yes/no dialog (keyboard, mouse, controller). Resolves true for the second button; with fields
// ([{ label, secret, value }]) it resolves their values instead (false when cancelled).
function ask(title, text, yes, fields, safe) { // safe: the yes button isn't a warning
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  $('ask-fields').replaceChildren(...(fields || []).map((f) => {
    const l = el('label', null, f.label), i = document.createElement('input');
    i.type = f.secret ? 'password' : 'text'; i.spellcheck = false; i.autocomplete = 'off'; i.value = f.value || '';
    l.append(i); return l;
  }));
  $('ask-yes').textContent = yes;
  $('ask-yes').className = safe ? 'go' : 'danger';
  $('ask').hidden = false;
  sfx('ask');
  return new Promise((resolve) => { st.ask = { resolve, i: 0 }; askFocus(0); $('ask-fields').querySelector('input')?.focus(); });
}
function askFocus(i) {
  const b = [$('ask-no'), $('ask-yes')];
  if (i !== st.ask.i) sfx('move');
  st.ask.i = i;
  b.forEach((x, k) => x.classList.toggle('focus', k === i));
  b[i].focus({ preventScroll: true });
}
function answer(yes) {
  const a = st.ask;
  if (!a) return;
  st.ask = null;
  $('ask').hidden = true;
  sfx(yes ? 'ok' : 'back');
  const inputs = [...$('ask-fields').querySelectorAll('input')];
  a.resolve(yes && inputs.length ? inputs.map((i) => i.value) : yes);
}
$('ask-no').onclick = () => answer(false);
$('ask-yes').onclick = () => answer(true);
$('ask').onclick = (e) => { if (e.target === $('ask')) answer(false); };

// A game left running (muted) while browsing: first in the recent row, with an animated border.
function nowPlaying(p) {
  if ((st.playing?.id || null) === (p?.id || null)) return playLabel();
  st.playing = p;
  if (p) st.focusId = p.id;
  setGames(st.games);
  playLabel();
}

// ---------- actions ----------
// Launch: "starting" screen until the game is detected, then a black screen while it runs;
// when it closes, back to its page. Untracked launches just show the starting screen briefly.
async function launch() {
  const g = st.cur;
  if (!g || st.launching || st.ask) return;
  // Only one game at a time: check (live) what is running first.
  const cur = await L.runningGame?.();
  if (cur?.id === g.id) { sfx('ok'); return L.resumeGame(); }
  if (cur) {
    const yes = await ask(t('Chiudere {game}?', { game: cur.title }), t('{game} è ancora aperto. Per avviare {next} va chiuso: i progressi non salvati andranno persi.', { game: cur.title, next: g.title }), t('Chiudi e avvia'));
    if (!yes || st.launching) return;
    st.launching = g.id;
    $('launch-what').textContent = t('Chiusura in corso…');
    $('launch-title').textContent = cur.title;
    $('launching').hidden = false;
    await L.closeGame();
    if (st.launching !== g.id) return; // cancelled meanwhile
    if (await L.runningGame()) return endLaunch(); // it refused: said by 'stuck'
  }
  st.launching = g.id;
  sfx('launch');
  $('launch-what').textContent = t('Avvio in corso…');
  $('launch-title').textContent = g.title;
  $('launching').hidden = false;
  let tracked = false;
  try {
    tracked = await L.launchGame(g.id);
  } catch (e) {
    endLaunch();
    toast(t('Impossibile avviare {game}: {error}', { game: g.title, error: String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }));
    return;
  }
  if (!tracked) setTimeout(() => { if (st.launching === g.id && !body.classList.contains('ingame')) endLaunch(); }, 2500);
}
function endLaunch() {
  $('launching').hidden = true;
  body.classList.remove('ingame');
  st.launching = false;
}
function cancelLaunch() {
  if (body.classList.contains('ingame')) return; // the game is running: the black screen stays until it closes
  L.cancelLaunch?.();
  sfx('back');
  endLaunch();
}
L.onGameState?.(({ id, state }) => {
  const g = st.games.find((x) => x.id === id);
  if (state === 'away') { // overlay "Libreria": the launcher is back in front, the game keeps running muted
    endLaunch();
    nowPlaying({ id, title: g?.title || '' });
    return;
  }
  if (state === 'stuck') { toast(t('{game} non si lascia chiudere: chiudilo dal gioco.', { game: g?.title || t('Il gioco') })); return; }
  if ((state === 'closed' || state === 'exited') && st.cur?.id === id) { clipsLoad(st.cur); loadAch(st.cur); } // clips and achievements made while playing
  // 'exited' with the bar still there: it closed just as we were going back to it.
  if (state === 'closed' || (state === 'exited' && st.playing?.id === id)) { nowPlaying(null); toast(t('{game} è stato chiuso.', { game: g?.title || t('Il gioco') }), 'close'); return; }
  if (state === 'running' && st.playing?.id === id) { nowPlaying(null); st.launching = id; } // resumed
  if (id !== st.launching) return;
  if (state === 'running') { $('launching').hidden = true; body.classList.add('ingame'); }
  else if (state === 'exited') {
    nowPlaying(null);
    endLaunch();
    showSection('play');
    $('detail').animate([{ opacity: 0, transform: 'scale(1.02)' }, { opacity: 1, transform: 'none' }], { duration: reduced ? 0 : 500, easing: E });
  } else if (state === 'failed') { endLaunch(); toast(t('Il gioco non risulta avviato.')); }
});

let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true; $('status').textContent = t('Aggiornamento librerie…');
  try { setGames(await L.refreshGames()); } catch (e) { toast(t('Aggiornamento non riuscito')); $('status').textContent = ''; }
  refreshing = false;
}
function stamp() { $('status').textContent = t('Aggiornato alle {time}', { time: new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) }); }

// Search lives in the library header.
function openSearch(initial) {
  const s = $('search');
  sfx('ok');
  s.hidden = false; st.searching = true;
  if (initial != null) s.value = initial;
  s.focus();
  s.oninput();
}
function closeSearch(clear, silent) {
  const s = $('search');
  if (clear && st.query) { s.value = ''; st.query = ''; if (!silent) renderLibrary(); }
  s.hidden = !st.query; st.searching = false;
  s.blur();
  if (!silent) $('grid').children[st.lIdx]?.focus({ preventScroll: true });
}
$('search').oninput = () => { st.query = $('search').value.trim(); renderLibrary(); };
$('search').onfocus = () => { st.searching = true; };
$('search').addEventListener('blur', () => { st.searching = false; });

// ---------- settings ----------
// Full settings window: categories on the left, rows on the right.
// Rows: toggle (on/off), choice (‹ value ›), color (theme swatches), action (button), info (text).
// Controller: LB/RB or left/right between panes, up/down rows, A toggles/cycles, B closes.
let appInfo = { themes: {} };
L.appInfo?.().then((i) => { appInfo = i; applySettings(); }).catch(() => {});
ctRefresh();
L.onThemeChanged?.(ctRefresh);
const SICON = {
  general: '<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM19.4 13.5l1.6 1.2-1.8 3.1-1.9-.7a7.6 7.6 0 0 1-2 1.2l-.3 2H11l-.3-2a7.6 7.6 0 0 1-2-1.2l-1.9.7L5 14.7l1.6-1.2a7.7 7.7 0 0 1 0-2.4L5 9.9l1.8-3.1 1.9.7a7.6 7.6 0 0 1 2-1.2l.3-2H13l.3 2a7.6 7.6 0 0 1 2 1.2l1.9-.7 1.8 3.1-1.6 1.2a7.7 7.7 0 0 1 0 2.4z"/>',
  look: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.3 0 1.8-.9 1.4-1.9-.5-1.2.2-2.3 1.5-2.3h1.6a4 4 0 0 0 4-4c0-4.9-3.8-8.8-8.5-8.8z"/><circle cx="7.8" cy="11" r="1.2"/><circle cx="10.5" cy="7.4" r="1.2"/><circle cx="15" cy="7.8" r="1.2"/>',
  library: '<path d="M4 4.5h6.5v6.5H4zM13.5 4.5H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z"/>',
  ingame: '<path d="M7 8.5h10a4 4 0 0 1 3.9 4.8l-.8 3.6a2 2 0 0 1-3.5.8L14.9 16H9.1l-1.7 1.7a2 2 0 0 1-3.5-.8l-.8-3.6A4 4 0 0 1 7 8.5zM8 11v3M6.5 12.5h3"/><circle cx="15.5" cy="12" r=".6"/><circle cx="17" cy="13.6" r=".6"/>',
  controller: '<path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z"/>',
  notify: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  account: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.4"/>',
  medal: '<circle cx="12" cy="14.5" r="5"/><path d="M9.5 10.2 6.5 4h4L12 7.5 13.5 4h4l-3 6.2"/>',
  breaks: '<path d="M5 9.5h11v5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14.5zM16 10.5h1.5a2.25 2.25 0 0 1 0 4.5H16M8.5 3.5v2.5M12.5 3.5v2.5"/>',
  paddesk: '<rect x="3.5" y="4.5" width="17" height="11" rx="2"/><path d="M12 15.5v4M8.5 19.5h7"/>',
  epic: '<path d="M8 4.5h8v5a4 4 0 0 1-8 0zM8 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16 6h3.5v1.5A3.5 3.5 0 0 1 16 11M12 13.5v4M8.5 19.5h7"/>',
  'dexco-3d': '<path d="M4 5v14M8 5v14M12 5h1.5a7 7 0 0 1 0 14H12z"/>',
  market: '<path d="M4.5 9.5 6 4.5h12l1.5 5a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0zM6 12v7.5h12V12"/>',
  clips: '<rect x="3" y="6.5" width="13" height="11" rx="2.5"/><path d="M16 10.5l4.5-2.5v8L16 13.5"/>',
  community: '<path d="M9.5 4.5h5v3a2.5 2.5 0 0 1-5 0zM4.5 14.5h5v3a2.5 2.5 0 0 1-5 0zM14.5 14.5h5v3a2.5 2.5 0 0 1-5 0zM12 10v2.5M7 14.5v-2h10v2"/>',
};
const REFRESH_STEPS = [5, 10, 15, 30, 60];
const MEDAL_KEYS = ['', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'Alt+F8', 'Alt+F9', 'Alt+F10', 'Ctrl+F8', 'Ctrl+F9'];
const CLIP_KEYS = ['', 'F6', 'F7', 'F8', 'F9', 'F10', 'Alt+F8', 'Alt+F9', 'Alt+F10', 'Ctrl+F8', 'Ctrl+F9'];
const mins = (m) => (m < 60 ? t('{n} min', { n: m }) : m % 60 ? t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }) : t(m === 60 ? '{n} ora' : '{n} ore', { n: m / 60 }));
const sset = { cat: 0, row: 0, pane: 'rows', edit: false, market: 'all' }; // edit: left/right change the row's value (ok on a choice); market: the Marketplace filter, all | themes | ext

function settingCats() {
  const s = st.settings;
  const toggle = (label, desc, key) => ({ type: 'toggle', label, desc, on: !!s[key], set: (v) => save({ [key]: v }) });
  const choice = (label, desc, key, options) => ({ type: 'choice', label, desc, value: s[key], options, set: (v) => save({ [key]: v }) });
  const local = (key, def) => localStorage.getItem(key) ?? def;
  const stores = Object.entries(STORES).filter(([k]) => k !== 'manual' && st.games.some((g) => g.source === k));
  return [
    { id: 'general', label: t('Generale'), rows: () => [
      { type: 'choice', label: t('Lingua'), desc: t('Lingua dell’interfaccia.'), value: LANG, options: LANGS,
        set: async (v) => { await save({ lang: v }); localStorage.setItem('lang', v); location.reload(); } },
      toggle(t('Avvio con Windows'), t('Apri il launcher all’accensione del PC.'), 'autostart'),
      toggle(t('Schermo intero'), t('Occupa tutto lo schermo, come una console.'), 'fullscreen'),
      toggle(t('Animazione di avvio'), t('Il logo animato all’apertura del launcher.'), 'intro'),
      choice(t('Aggiorna le librerie'), t('Ogni quanto cercare giochi installati o rimossi.'), 'refreshMinutes', REFRESH_STEPS.map((m) => [m, t('ogni {n} min', { n: m })])),
      { type: 'action', label: t('Aggiorna ora'), desc: t('Rileggi subito Steam, Epic, Xbox, EA e Ubisoft.'), btn: t('Aggiorna'), run: () => { closeSettings(); refresh(); } },
      { type: 'action', label: t('Esci dal launcher'), btn: t('Esci'), danger: true, run: () => L.quit() },
    ] },
    { id: 'look', label: t('Aspetto'), rows: () => [
      choice(t('Tema'), t('I colori seguono il gioco selezionato, oppure restano sempre gli stessi.'), 'theme', [['game', t('Colori del gioco')], ['fixed', t('Fisso')], ['community', t('Installato')]]),
      ...(s.theme === 'community' ? [{ type: 'choice', label: t('Tema installato'), desc: t('Dal Marketplace, oppure una cartella in themes dentro alla cartella dei dati di Dexco. I temi non validi sono in Community.'),
        value: s.communityTheme || '', options: [['', t('Nessuno')], ...ctPkgs.filter((p) => p.ok).map((p) => [p.id, p.name])], set: (v) => save({ communityTheme: v || null }) }] : []),
      ...(s.theme === 'fixed' ? [{ type: 'color', label: t('Colore del tema'), value: s.accent, options: Object.entries(appInfo.themes || {}), set: (v) => save({ accent: v }) }] : []),
      toggle(t('Sfondo del gioco in home'), t('Mostra l’immagine del gioco selezionato dietro alla home.'), 'homeBg'),
      choice(t('Animazioni'), t('Ridotte: passaggi istantanei, meno movimento.'), 'motion', [['full', t('Complete')], ['reduced', t('Ridotte')]]),
      choice(t('Dimensione copertine'), t('Più piccole: più giochi sullo schermo.'), 'cardSize', [['s', t('Piccole')], ['m', t('Medie')], ['l', t('Grandi')]]),
      choice(t('Orologio'), null, 'clock', [['24', t('24 ore')], ['12', t('12 ore')], ['off', t('Nascosto')]]),
      choice(t('Dimensione interfaccia'), t('Più grande per giocare dal divano. Ctrl+0 la riporta al 100%.'), 'uiScale', [[90, '90%'], [100, '100%'], [110, '110%'], [125, '125%'], [150, '150%']]),
    ] },
    { id: 'library', label: t('Libreria'), rows: () => [
      choice(t('Giochi in home'), t('Quanti giochi recenti mostrare nella prima riga.'), 'homeCount', [[5, '5'], [8, '8'], [10, '10'], [15, '15']]),
      choice(t('Ordine della libreria'), t('Si cambia anche dalla libreria con LT/RT.'), 'sort', SORTS.map(([k, v]) => [k, v])),
      toggle(t('Giochi non installati nella home'), t('In Libreria ci sono sempre (filtro Installati). Per ora solo Steam.'), 'showAll'),
      ...stores.map(([k, v]) => ({ type: 'toggle', label: t('Giochi {store}', { store: v }), desc: t('Mostra i giochi di {store} nel launcher.', { store: v }), on: !(s.hiddenStores || []).includes(k),
        set: (on) => save({ hiddenStores: on ? (s.hiddenStores || []).filter((x) => x !== k) : [...(s.hiddenStores || []), k] }) })),
      { type: 'action', label: t('Aggiungi un gioco'), desc: t('Scegli il file .exe di un gioco che Dexco non trova da solo. Se si avvia con un comando, scrivi anche gli argomenti.'), btn: t('Aggiungi'), run: addManualGame },
      ...st.games.filter((g) => g.source === 'manual').map((g) => ({ type: 'action', label: g.title, desc: [g.launch.target, ...(g.launch.args || [])].join(' '), btn: t('Rimuovi'), danger: true,
        run: async () => { await L.manualRemove(g.id); toast(t('{game} rimosso dalla libreria.', { game: g.title }), 'trash'); drawSettings(); } })),
    ] },
    { id: 'ingame', label: t('In gioco'), rows: () => [
      { type: 'info', label: t('Menu in gioco'), desc: t('Apre l’overlay sopra al gioco.'), value: t('Alt+Maiusc+G · tasto Xbox') },
      { type: 'action', label: t('Anteprima menu in gioco'), desc: t('Apre l’overlay con il gioco selezionato, senza avviarlo.'), btn: t('Prova'), run: () => L.previewOverlay(byId(st.focusId)?.id || st.home[0]?.id) },
      toggle(t('Metti in pausa il gioco in libreria'), t('In libreria il gioco si ferma fino a quando riprendi, così non riceve nemmeno i comandi del controller. Non vale per i giochi con anti-cheat.'), 'freezeAway'),
      toggle(t('Silenzia il gioco in libreria'), t('Quando torni alla libreria dall’overlay, l’audio del gioco si ferma fino a quando riprendi.'), 'muteAway'),
    ] },
    ...(canClip() ? [{ id: 'clips', label: t('Clip'), rows: () => [
      ...(hasFeature('clips') ? [
        choice(t('Durata delle clip'), t('Quanti degli ultimi secondi di gioco salvare.'), 'clipSeconds', [30, 60, 120].map((n) => [n, n < 60 ? t('{n} secondi', { n }) : mins(n / 60)])),
        choice(t('Tasto per salvare una clip'), t('Funziona mentre giochi. Dal controller: menu in gioco, Clip e screenshot, Salva clip.'), 'clipKey', CLIP_KEYS.map((k) => [k, k || t('Nessuno')])),
        toggle(t('Clip con il tasto Share del controller'), t('Su Xbox il tasto Share, su PlayStation Share o Create. Se si apre anche la Game Bar, disattivala nelle impostazioni di Windows.'), 'clipShare'),
        toggle(t('Registra Discord'), t('Su una traccia a parte: la puoi togliere da ogni clip. Vale per l’app di Discord, non per Discord nel browser.'), 'clipDiscord'),
        toggle(t('Registra il microfono'), t('Su una traccia a parte: la puoi togliere da ogni clip.'), 'clipMic'),
        { type: 'action', label: t('Cartella delle clip'), desc: t('In Video, dentro Dexco: una cartella per ogni gioco.'), btn: t('Apri'), run: () => L.clipsFolder() },
      ] : [ // with both, the in-game menu uses Dexco's own
        choice(t('Medal: tasto clip'), t('Lo stesso tasto impostato in Medal.'), 'medalClipKey', MEDAL_KEYS.map((k) => [k, k || t('Nessuno')])),
        choice(t('Medal: tasto screenshot'), t('Lo stesso tasto impostato in Medal.'), 'medalShotKey', MEDAL_KEYS.map((k) => [k, k || t('Nessuno')])),
      ]),
      choice(t('Salvaschermo'), t('Dopo quanto tempo senza usare il launcher partono le clip del gioco selezionato.'), 'saverMinutes', [[0, t('Mai')], ...[5, 10, 20, 30].map((m) => [m, t('dopo {t}', { t: mins(m) })])]),
    ] }] : []),
    { id: 'controller', label: t('Controller'), rows: () => [
      toggle(t('Inverti A e B'), t('Conferma con B e torna indietro con A, come sulle console Nintendo. Vale anche nell’overlay.'), 'swapAB'),
      choice(t('Sensibilità stick'), t('Quanto inclinare lo stick per muoverti nei menu.'), 'stick', [['high', t('Alta')], ['mid', t('Media')], ['low', t('Bassa')]]),
    ] },
    { id: 'notify', label: t('Notifiche'), rows: () => [
      { type: 'choice', label: t('Posizione'), desc: t('Angolo dello schermo dove compaiono le notifiche.'), value: s.notifyPos, options: [['tr', t('In alto a destra')], ['tl', t('In alto a sinistra')], ['br', t('In basso a destra')], ['bl', t('In basso a sinistra')]],
        set: async (v) => { await save({ notifyPos: v }); L.previewNotify(byId(st.focusId)?.id || st.home[0]?.id); } },
      choice(t('Durata'), t('Per quanto resta visibile ogni notifica.'), 'notifySeconds', [4, 6, 8, 10].map((n) => [n, t('{n} secondi', { n })])),
      toggle(t('Notifiche obiettivi'), t('Mostra un avviso con i colori del gioco quando sblocchi un obiettivo.'), 'notifyAch'),
      ...(hasFeature('breaks') ? [
        choice(t('Primo promemoria'), null, 'remindFirst', [60, 90, 120, 180, 240].map((m) => [m, t('dopo {t}', { t: mins(m) })])),
        choice(t('Poi ripeti'), null, 'remindEvery', [30, 60, 90, 120].map((m) => [m, t('ogni {t}', { t: mins(m) })])),
      ] : []),
      { type: 'action', label: t('Anteprima notifica obiettivo'), desc: t('Mostra un obiettivo sbloccato con i colori del gioco selezionato.'), btn: t('Prova'), run: () => L.previewNotify(byId(st.focusId)?.id || st.home[0]?.id) },
      { type: 'action', label: t('Prova notifica dentro al gioco'), desc: t('Avvia il gioco (es. Red Dead Redemption 2), torna qui, premi Prova e rientra nel gioco: dopo 10 secondi arriva un obiettivo di prova sopra al gioco.'), btn: t('Prova tra 10 s'), run: () => L.previewNotify(st.playing?.id || byId(st.focusId)?.id, 10000) },
    ] },
    { id: 'sound', label: t('Suoni'), rows: () => [
      { type: 'toggle', label: t('Suoni dell’interfaccia'), desc: t('Avvio, movimento, conferma, notifiche.'), on: local('sounds', '1') !== '0', set: (v) => { localStorage.setItem('sounds', v ? '1' : '0'); if (v) sfx('on'); drawSettings(); } },
      { type: 'choice', label: t('Volume suoni'), value: Number(local('soundVolume', 100)), options: [25, 50, 75, 100].map((v) => [v, `${v}%`]),
        set: (v) => { localStorage.setItem('soundVolume', String(v)); sfx('ok'); drawSettings(); } },
    ] },
    { id: 'account', label: t('Account'), rows: () => [
      !hasFeature('epic')
        ? { type: 'action', label: 'Epic Games', desc: t('Per gli obiettivi Epic installa “Obiettivi Epic” dal Marketplace.'), btn: t('Marketplace'), run: () => { sset.market = 'all'; settingsTo('market'); } }
        : st.epic
        ? { type: 'action', label: 'Epic Games', desc: t('Collegato come {name}. Serve per gli obiettivi Epic.', { name: st.epic.displayName }), btn: t('Esci'), danger: true, run: async () => { await L.epicLogout(); st.epic = null; toast(t('Account Epic scollegato.')); drawSettings(); } }
        : { type: 'action', label: 'Epic Games', desc: t('Accedi per vedere i tuoi obiettivi Epic (la password la scrivi sulla pagina di Epic).'), btn: t('Accedi'), run: epicLogin },
      { type: 'info', label: 'Steam, Xbox, EA, Ubisoft', desc: t('Letti dal PC, nessun accesso richiesto.'), value: t('Automatico') },
    ] },
    { id: 'market', label: t('Marketplace'), rows: marketRows },
    { id: 'community', label: t('Community'), rows: communityRows },
    { id: 'info', label: t('Informazioni'), rows: () => [
      { type: 'info', label: 'Dexco', value: appInfo.version ? t('versione {v}', { v: appInfo.version }) : '' },
      { type: 'action', label: t('Controlla aggiornamenti'), desc: t('Cerca subito una nuova versione su GitHub.'), btn: t('Controlla'), run: () => { upd.manual = true; L.updateCheck(); } },
      { type: 'info', label: t('Giochi trovati'), value: String(st.games.length) },
      { type: 'action', label: t('Cartella dei dati'), desc: appInfo.dataDir, btn: t('Apri'), run: () => L.openDataFolder() },
    ] },
  ];
}
// Settings › Libreria: pick an exe, then confirm or change its name and type its arguments, if any.
async function addManualGame() {
  const p = await L.manualPick();
  if (!p) return;
  const r = await ask(t('Aggiungi un gioco'), p.exe, t('Aggiungi'), [{ label: t('Nome'), value: p.title }, { label: t('Argomenti (facoltativi)') }]);
  if (!r) return;
  if (await L.manualAdd(r[0], r[1])) { toast(t('{game} aggiunto alla libreria.', { game: r[0].trim() }), 'install'); drawSettings(); }
  else toast(t('Scrivi un nome per il gioco.'));
}
// Settings › Community: folders, themes, integrations (with consent), the local endpoint, the guide.
// The lists come from main (loadCommunity); themes are the ones the Aspetto category uses too.
const reason = (x) => t(x.error || '', x.errorParams || undefined);
function communityRows() {
  const s = st.settings, api = st.comm.api || {};
  const INT_STATE = { off: t('Disattivata'), running: t('In funzione'), 'needs-approval': t('Chiede nuovi permessi: riattivala per approvarli') };
  const themes = ctPkgs.filter((p) => !p.official).map((p) => ({ type: 'info', label: p.name, desc: [t('Tema'), p.author, p.version && t('versione {v}', { v: p.version })].filter(Boolean).join(' · '),
    value: p.ok ? 'OK' : t('Non valido: {reason}', { reason: reason(p) }) }));
  const ints = st.comm.ints.map((i) => {
    const desc = [t('Integrazione'), i.author, i.version && t('versione {v}', { v: i.version })].filter(Boolean).join(' · ');
    if (!i.ok) return { type: 'info', label: i.name, desc, value: t('Non valida: {reason}', { reason: reason(i) }) };
    const state = i.state === 'error' ? t('In errore: {reason}', { reason: reason(i) }) : INT_STATE[i.state] || i.state;
    const on = i.state === 'running' || i.state === 'error';
    return { type: 'action', label: i.name, desc: `${desc}\n${state}`, btn: on ? t('Disattiva') : t('Attiva'), danger: on,
      run: () => (on ? integrationOff(i) : integrationOn(i)) };
  });
  let apiDesc = t('Le app e gli script sul PC possono mandarti notifiche (solo da 127.0.0.1).');
  if (s.localApi && api.enabled) apiDesc = t('Porta {port} · token {token}', { port: api.port, token: api.token }) + (api.error ? '\n' + t('Non avviato: {error}', { error: api.error }) : '');
  return [
    { type: 'action', label: t('Apri cartella temi'), desc: t('Copia qui la cartella di un tema.'), btn: t('Apri'), run: () => L.openCommunityFolder('themes') },
    { type: 'action', label: t('Apri cartella integrazioni'), desc: t('Copia qui la cartella di un’integrazione, poi attivala qui sotto.'), btn: t('Apri'), run: () => L.openCommunityFolder('integrations') },
    ...(themes.length ? themes : [{ type: 'info', label: t('Temi'), value: t('Nessun tema installato') }]),
    ...(ints.length ? ints : [{ type: 'info', label: t('Integrazioni'), value: t('Nessuna integrazione installata') }]),
    { type: 'toggle', label: t('Notifiche da altre app'), desc: apiDesc, on: !!s.localApi,
      set: async (v) => { await save({ localApi: v }); await loadCommunity(); } },
    { type: 'action', label: t('Guida per creare temi e integrazioni'), desc: t('Si apre nel browser, su GitHub.'), btn: t('Apri'), run: () => L.openCommunityGuide() },
  ];
}
async function loadCommunity() {
  try {
    const [ints, api] = await Promise.all([L.integrationsList(), L.localApiInfo(), ctRefresh()]);
    st.comm = { ints: ints || [], api: api || {} };
  } catch { /* keep what was shown */ }
  if (topView() === 'settings') drawSettings();
}
L.onIntegrations?.(() => loadCommunity());
// Consent: the permissions in plain words (plus the game events every integration gets); enabled only on yes.
async function integrationOn(i) {
  const lines = [...(i.permissions || []).map(([k, p]) => t(k, p)), t('Sapere quale gioco avvii')];
  if (!await consent(t('Attivare {name}?', { name: i.name }), lines, t('Attiva'))) return;
  try { await L.integrationEnable(i.id, i.requested); } catch (e) {
    const err = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    toast(t('Impossibile attivare {name}: {error}', { name: i.name, error: t(err) })); // main's reasons are DICT keys
  }
  await loadCommunity();
}
async function consent(title, lines, yes) {
  // The community theme is switched off while the consent is on screen, so it cannot hide or relabel it.
  // A media query (not style.disabled) survives the theme's CSS being reloaded meanwhile.
  const theme = document.getElementById('community-theme');
  const media = theme?.getAttribute('media');
  theme?.setAttribute('media', 'not all');
  try { return await ask(title, lines.map((l) => '• ' + l).join('\n'), yes, null, true); } finally {
    if (theme) { if (media == null) theme.removeAttribute('media'); else theme.setAttribute('media', media); }
  }
}
async function integrationOff(i) {
  try { await L.integrationDisable(i.id); } catch { /* shown as it is */ }
  await loadCommunity();
}


async function epicLogin() {
  try {
    const r = await L.epicLogin();
    if (r) { st.epic = r; toast(t('Collegato come {name}: ora vedi gli obiettivi Epic.', { name: r.displayName }), 'install'); }
  } catch (e) { toast(t('Accesso a Epic non riuscito: {error}', { error: String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })); }
  drawSettings();
}
// Applied at once (quick repeated presses build on each other), then saved.
async function save(patch) {
  st.settings = { ...st.settings, ...patch };
  applySettings();
  drawSettings();
  try { await L.setSettings(patch); } catch { toast(t('Impossibile salvare le impostazioni')); }
}

// Settings that change the look/behavior of the launcher itself.
function applySettings() {
  const s = st.settings;
  st.showAll = !!s.showAll;
  // Capped by the window height, so at a large size on a short screen everything (settings included) still fits.
  document.documentElement.style.fontSize = `min(calc(clamp(14px, 1.2vw, 26px) * ${(Number(s.uiScale) || 100) / 100}), 2.7vh)`;
  reduced = sysReduced || s.motion === 'reduced';
  body.classList.toggle('calm', reduced);
  body.dataset.card = s.cardSize || 'm';
  body.classList.toggle('swap', !!s.swapAB);
  tick(); saverArm();
  const fixed = s.theme === 'fixed' && appInfo.themes?.[s.accent];
  if (ctFixed()) { body.style.removeProperty('--accent'); body.style.removeProperty('--bg'); } // the theme CSS sets them
  else if (fixed) { body.style.setProperty('--accent', fixed.accent); body.style.setProperty('--bg', fixed.bg); }
  else { const g = st.cur && topView() === 'detail' ? st.cur : byId(st.focusId); if (g) theme(g); }
  setGames(st.games);
  if (topView() === 'main') homeFocus(st.hIdx, true);
}

const VERIFIED = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.5l2.6 2.2 3.4-.3.9 3.3 2.9 1.8-1.3 3.2 1.3 3.2-2.9 1.8-.9 3.3-3.4-.3L12 22l-2.6-2.3-3.4.3-.9-3.3-2.9-1.8 1.3-3.2-1.3-3.2 2.9-1.8.9-3.3 3.4.3z"/><path d="m8 12 2.7 2.7L16 9.4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'; // only for official features (marketRows)
function drawSettings() {
  const cats = settingCats();
  sset.cat = clamp(sset.cat, cats.length);
  const cat = cats[sset.cat];
  $('set-cats').replaceChildren(...cats.map((c, i) => {
    const b = el('button', 'scat' + (i === sset.cat ? ' on' : ''));
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(i === sset.cat)); b.tabIndex = -1;
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${SICON[c.id]}</svg>`;
    b.append(el('span', null, c.label));
    b.onclick = () => { if (i !== sset.cat) sfx('tab'); sset.cat = i; sset.row = 0; sset.pane = 'rows'; sset.edit = false; drawSettings(); };
    return b;
  }));
  $('set-title').querySelector('span').textContent = cat.label;
  const rows = cat.rows();
  sset.row = clamp(sset.row, rows.length);
  st.rows = rows;
  if (!editable(rows[sset.row])) sset.edit = false; // the list changed under it
  $('set-rows').replaceChildren(...rows.map((r, i) => {
    const b = el('div', 'srow' + (r.type === 'info' ? ' static' : ''));
    b.tabIndex = -1;
    if (r.icon) { b.classList.add('feat'); b.insertAdjacentHTML('beforeend', `<svg class="ficon" viewBox="0 0 24 24" aria-hidden="true">${SICON[r.icon]}</svg>`); }
    if (r.fresh) b.classList.add('fresh');
    const t = el('div', 'stext');
    t.append(el('b', null, r.label));
    if (r.verified) { const v = el('span', 'verified', window.t('Verificato · fatto da Dexco')); v.insertAdjacentHTML('afterbegin', VERIFIED); t.append(v); }
    if (r.desc) t.append(el('small', null, r.desc));
    if (r.where) t.append(el('small', 'where', r.where));
    b.append(t, control(r));
    b.onclick = (e) => { sset.row = i; sset.pane = 'rows'; sset.edit = false; const d = e.target.closest('[data-d]')?.dataset.d; const sw = e.target.closest('[data-v]')?.dataset.v; if (sw != null && r.type === 'color') { sfx('step'); r.set(sw); } else rowAct(r, d ? Number(d) : undefined); };
    b.onmouseenter = () => { if (body.dataset.input === 'mouse') { if (i !== sset.row) sset.edit = false; sset.row = i; sset.pane = 'rows'; markSettings(); } };
    return b;
  }));
  markSettings();
}
function control(r) {
  if (r.type === 'toggle') { const c = el('span', 'switch' + (r.on ? ' on' : '')); c.setAttribute('role', 'switch'); c.setAttribute('aria-checked', String(r.on)); return c; }
  if (r.type === 'choice') {
    const c = el('span', 'choice');
    const cur = r.options.find(([v]) => v === r.value) || r.options[0];
    c.append(el('span', 'arr', '‹'), el('b', null, cur[1]), el('span', 'arr', '›'));
    c.firstChild.dataset.d = '-1'; c.lastChild.dataset.d = '1';
    return c;
  }
  if (r.type === 'color') {
    const c = el('span', 'swatches');
    for (const [k, t] of r.options) { const sw = el('span', 'sw' + (k === r.value ? ' on' : '')); sw.dataset.v = k; sw.title = window.t(t.label); sw.style.background = `linear-gradient(135deg, ${t.accent} 55%, ${t.bg} 55%)`; c.append(sw); }
    return c;
  }
  if (r.type === 'action') return el('span', 'sbtn' + (r.danger ? ' danger' : r.tone ? ' ' + r.tone : ''), r.btn);
  return el('span', 'sval', r.value || '');
}
const editable = (r) => r?.type === 'choice' || r?.type === 'color';
// A click or ok (dir undefined), or a step (dir -1/1) on a choice.
function rowAct(r, dir) {
  if (!r) return;
  if (r.type === 'toggle') { sfx(r.on ? 'off' : 'on'); r.set(!r.on); }
  else if (editable(r)) {
    const keys = r.type === 'color' ? r.options.map(([k]) => k) : r.options.map(([v]) => v);
    const i = keys.indexOf(r.value);
    sfx('step');
    r.set(keys[(Math.max(0, i) + (dir ?? 1) + keys.length) % keys.length]);
  } else if (r.type === 'action') { sfx('ok'); r.run(); }
}
function markSettings() {
  const rows = $('set-rows').children, cats = $('set-cats').children;
  [...rows].forEach((x, k) => x.classList.toggle('focus', sset.pane === 'rows' && k === sset.row));
  [...rows].forEach((x, k) => x.classList.toggle('edit', sset.edit && k === sset.row));
  [...cats].forEach((x, k) => x.classList.toggle('focus', sset.pane === 'cats' && k === sset.cat));
  const f = sset.pane === 'rows' ? rows[sset.row] : cats[sset.cat];
  f?.focus({ preventScroll: true });
  f?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
}
function settingsAct(a) {
  const n = st.rows.length, cats = $('set-cats').children.length;
  if (sset.edit && (a === 'ok' || a === 'back')) { sset.edit = false; sfx(a); markSettings(); return; }
  if (a === 'back' || a === 'settings') return closeSettings();
  if (a === 'prevTab' || a === 'nextTab') { sfx('tab'); sset.cat = (sset.cat + (a === 'prevTab' ? -1 : 1) + cats) % cats; sset.row = 0; sset.edit = false; drawSettings(); return; }
  if (sset.pane === 'cats') {
    if (a === 'up' || a === 'down') { const c = clamp(sset.cat + (a === 'up' ? -1 : 1), cats); if (c !== sset.cat) { sfx('move'); sset.cat = c; sset.row = 0; drawSettings(); } }
    else if (a === 'right' || a === 'ok') { sset.pane = 'rows'; sfx('move'); markSettings(); }
    return;
  }
  const r = st.rows[sset.row];
  if (sset.edit) { if (a === 'left' || a === 'right') rowAct(r, a === 'left' ? -1 : 1); return; }
  if (a === 'up' || a === 'down') { const i = clamp(sset.row + (a === 'up' ? -1 : 1), n); if (i !== sset.row) { sfx('move'); sset.row = i; markSettings(); } }
  else if (a === 'left') { sset.pane = 'cats'; sfx('move'); markSettings(); }
  else if (a === 'ok' && editable(r)) { sset.edit = true; sfx('ok'); markSettings(); }
  else if (a === 'ok') rowAct(r);
}
async function openSettings() {
  if (topView() === 'settings' || st.busy) return;
  if (st.searching) closeSearch(false);
  sfx('open');
  st.stack.push('settings'); sset.row = 0; sset.pane = 'rows'; sset.edit = false; $('settings').hidden = false;
  drawSettings();
  try { st.settings = await L.getSettings(); st.epic = hasFeature('epic') ? await L.epicStatus() : null; drawSettings(); } catch { /* keep defaults shown */ }
  loadCommunity();
}
function closeSettings() {
  sfx('close');
  $('settings').hidden = true; st.stack.pop();
  if (topView() === 'main') homeFocus(st.hIdx); else if (topView() === 'library') libFocus(st.lIdx); else showSection(det.sec);
}
$('settings-btn').onclick = openSettings;
$('set-close').onclick = closeSettings;
for (const b of document.querySelectorAll('#winctl button')) b.onclick = () => { sfx('ok'); L.win?.(b.dataset.w); };
$('settings').onclick = (e) => { if (e.target === $('settings')) closeSettings(); };

// ---------- input dispatch ----------
function act(a) {
  if (st.intro) return;
  if (saverWake()) return; // the input that ends the screensaver does nothing else
  if (st.ask) {
    if (a === 'left' || a === 'right') askFocus(a === 'left' ? 0 : 1);
    else if (a === 'ok') answer(st.ask.i === 1);
    else if (a === 'back') answer(false);
    return;
  }
  if (st.launching) { if (a === 'back') cancelLaunch(); return; }
  if (st.busy) return;
  const v = topView();
  if (v === 'settings') return settingsAct(a);
  if (v === 'clip') return clipAct(a);
  if (v === 'panel') { if (a === 'back') back(); return; } // the panel page has the keyboard; this is the pad
  if (a === 'settings') return openSettings();
  if (a === 'refresh') return refresh();
  if (v === 'detail') {
    const c = 2; // matches #ach-list grid columns
    if (a === 'prevTab' || a === 'nextTab') {
      const secs = [...$('detail-tabs').querySelectorAll('button:not([hidden])')].map((b) => b.dataset.sec);
      sfx('tab'); showSection(secs[(secs.indexOf(det.sec) + (a === 'nextTab' ? 1 : -1) + secs.length) % secs.length]);
    }
    else if (a === 'back') back();
    else if (a === 'search') toggleFav(); // Y / triangle
    else if (det.sec === 'play') { if (a === 'ok') launch(); }
    else if (det.sec === 'clip') clipGridAct(a);
    else if (a === 'up' || a === 'down') setAchFocus(det.i + (a === 'up' ? -c : c));
    else if (a === 'left' || a === 'right') setAchFocus(det.i + (a === 'left' ? -1 : 1));
    return;
  }
  if (v === 'library') {
    if (st.searching) {
      if (a === 'back') { sfx('back'); closeSearch(true); } else if (a === 'down' || a === 'ok') closeSearch(false);
      return;
    }
    const c = cols();
    if (a === 'sortPrev' || a === 'sortNext') { cycleSort(a === 'sortPrev' ? -1 : 1); return; }
    if (a === 'prevTab' || a === 'nextTab') {
      const f = filters().map(([k]) => k), i = f.indexOf(st.filter);
      sfx('tab');
      setFilter(f[(i + (a === 'prevTab' ? -1 : 1) + f.length) % f.length]);
      return;
    }
    if (a === 'left' || a === 'right') libFocus(st.lIdx + (a === 'left' ? -1 : 1));
    else if (a === 'up' || a === 'down') libFocus(st.lIdx + (a === 'up' ? -c : c));
    else if (a === 'ok') openDetail(st.lib[st.lIdx]);
    else if (a === 'search') openSearch();
    else if (a === 'back') { if (st.query) { sfx('back'); closeSearch(true); } else back(); }
    return;
  }
  // main: up reaches the panel buttons in the header (when there are any), down goes back to the row
  if (st.top >= 0) {
    if (a === 'left' || a === 'right') topFocus(st.top + (a === 'left' ? -1 : 1));
    else if (a === 'ok') { const p = st.panels[st.top]; topFocus(-1); if (p) openPanel(p.id); }
    else if (a === 'down' || a === 'back') { topFocus(-1); homeFocus(st.hIdx); }
    return;
  }
  if (a === 'up' && st.panels.length) { sfx('move'); topFocus(0); return; }
  if (a === 'left' || a === 'right') homeFocus(st.hIdx + (a === 'left' ? -1 : 1));
  else if (a === 'ok') { const c = $('row').children[st.hIdx]; if (c?.dataset.lib) openLibrary(); else openDetail(st.home[st.hIdx]); }
  else if (a === 'back' && body.dataset.input === 'kb') openSettings();
}

function setInput(mode) {
  if (body.dataset.input === mode) return;
  body.dataset.input = mode;
  body.classList.toggle('nocursor', mode === 'pad');
}

const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'ok', Escape: 'back', F5: 'refresh', Backspace: 'back', PageUp: 'sortPrev', PageDown: 'sortNext' };
addEventListener('keydown', (e) => {
  setInput('kb');
  // Held down, these must not go on by themselves (open the page, then start the game).
  if (e.repeat && (e.key === 'Enter' || e.key === 'Escape' || (e.key === ' ' && !e.target.matches?.('input')))) { e.preventDefault(); return; }
  if (st.ask && e.target.matches?.('#ask-fields input')) { // typing in a dialog field
    if (e.key === 'Enter') { e.preventDefault(); answer(true); } else if (e.key === 'Escape') { e.preventDefault(); answer(false); }
    return; // Tab moves between fields
  }
  if (e.ctrlKey && e.key === '0') { e.preventDefault(); save({ uiScale: 100 }); return; } // way back from an interface size that is too big
  if (e.key === 'Tab') { e.preventDefault(); act(e.shiftKey ? 'prevTab' : 'nextTab'); return; }
  if (st.searching) {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); act(KEYS[e.key]); }
    return; // everything else edits the search text
  }
  if (topView() === 'library' && !st.ask && e.key.length === 1 && !e.ctrlKey && !e.altKey && e.key !== ' ') { e.preventDefault(); openSearch(e.key); return; }
  if (e.key === 'f' && e.ctrlKey) { e.preventDefault(); act('search'); return; }
  if (e.key === ' ') { e.preventDefault(); act('ok'); return; }
  const a = KEYS[e.key];
  if (!a) return;
  e.preventDefault();
  act(a);
});

// Mouse: hover focuses, click opens
let idleT;
addEventListener('mousemove', () => {
  if (saverWake()) return;
  if (body.dataset.input !== 'mouse') setInput('mouse');
  body.classList.remove('nocursor');
  clearTimeout(idleT); idleT = setTimeout(() => body.classList.add('nocursor'), 3000);
});
const indexIn = (list, e) => { const c = e.target.closest('.card'); return c ? [...list.children].indexOf(c) : -1; };
$('row').addEventListener('mouseover', (e) => { const i = indexIn($('row'), e); if (i >= 0 && body.dataset.input === 'mouse' && topView() === 'main') homeFocus(i); });
// Desktop: the ▶ on a hovered card starts the game right away (from its page, where it returns afterwards).
async function quickPlay(g) { await openDetail(g); if (topView() === 'detail') launch(); }
for (const list of [$('row'), $('grid')]) list.addEventListener('click', (e) => {
  if (!e.target.closest('.quick')) return;
  e.stopImmediatePropagation();
  const g = byId(e.target.closest('.card').dataset.id);
  if (g && !st.busy && topView() === (list.id === 'row' ? 'main' : 'library')) quickPlay(g);
}, true);
$('row').addEventListener('click', (e) => { const i = indexIn($('row'), e); if (i >= 0 && topView() === 'main') { homeFocus(i); act('ok'); } });
$('grid').addEventListener('mouseover', (e) => { const i = indexIn($('grid'), e); if (i >= 0 && body.dataset.input === 'mouse' && topView() === 'library' && i !== st.lIdx) { $('grid').children[st.lIdx]?.classList.remove('focus'); st.lIdx = i; e.target.closest('.card').classList.add('focus'); st.focusId = st.lib[i].id; $('lib-focus').textContent = st.lib[i].title; theme(st.lib[i]); } });
$('grid').addEventListener('click', (e) => { const i = indexIn($('grid'), e); if (i >= 0 && topView() === 'library') { if (st.searching) closeSearch(false); st.lIdx = i; act('ok'); } });

// Gamepad: poll every frame, D-pad/left stick with repeat, buttons fire on press
const BTN = { 0: 'ok', 1: 'back', 2: 'refresh', 3: 'search', 4: 'prevTab', 5: 'nextTab', 6: 'sortPrev', 7: 'sortNext', 9: 'settings', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const REPEAT = new Set(['up', 'down', 'left', 'right']);
const DELAY = 350, RATE = 90;
const STICK = { high: 0.3, mid: 0.5, low: 0.7 }; // dead zone per sensitivity
const held = {}; // action -> next fire time (0 = fired once, no repeat)
let ours = false; // the window had the focus at the last poll
window.addEventListener('blur', () => { ours = false; }); // no poll runs while the game covers the window
// Controller family, for the button glyphs shown in the UI (B / ○ / A for "back", LB / L1 / L for tabs).
const padType = (id) => (/054c|dualsense|dualshock|playstation/i.test(id) ? 'ps' : /057e|nintendo|pro controller|joy-con/i.test(id) ? 'ns' : 'xbox');
function poll(t) {
  requestAnimationFrame(poll);
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  if (!pads.length) return;
  const down = new Set();
  // Ignore input while another window (e.g. the game) has focus.
  const here = document.hasFocus();
  if (here) for (const p of pads) {
    body.dataset.pad = padType(p.id);
    const swap = st.settings.swapAB, DEAD = STICK[st.settings.stick] || 0.5;
    for (const [i, a] of Object.entries(BTN)) if (p.buttons[i]?.pressed) down.add(swap && a === 'ok' ? 'back' : swap && a === 'back' ? 'ok' : a);
    const [x = 0, y = 0] = p.axes;
    if (Math.abs(x) > DEAD && Math.abs(x) >= Math.abs(y)) down.add(x < 0 ? 'left' : 'right');
    else if (Math.abs(y) > DEAD) down.add(y < 0 ? 'up' : 'down');
  }
  for (const a of Object.keys(held)) if (!down.has(a)) delete held[a];
  for (const a of down) {
    // Pressed before the focus came here ("Libreria" in the in-game menu): not for this page, where it would press Riprendi.
    if (!(a in held) && !ours) held[a] = 0;
    else if (!(a in held)) { held[a] = REPEAT.has(a) ? t + DELAY : 0; setInput('pad'); act(a); }
    else if (held[a] && t >= held[a]) { held[a] = t + RATE; act(a); }
  }
  ours = here;
}
requestAnimationFrame(poll);

// ---------- boot ----------
function tick() {
  const c = st.settings.clock || '24';
  $('clock').hidden = c === 'off';
  $('clock').textContent = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: c === '12' });
}
tick(); setInterval(tick, 10000);
setInput('kb');
L.onGamesUpdated((g) => { stamp(); setGames(g); });
const settingsRead = L.getSettings().then((s) => {
  st.settings = s;
  if (s.lang && s.lang !== LANG) { localStorage.setItem('lang', s.lang); location.reload(); return; } // main's choice wins
  if (localStorage.getItem('showUninstalled') === '1' && !s.showAll) save({ showAll: true }); // older versions kept it here
  localStorage.removeItem('showUninstalled');
  applySettings();
}).catch(() => {});
L.listGames().then(setGames, () => setGames([]))
  .then(() => L.runningGame?.()).then((p) => p && nowPlaying(p)).catch(() => {}); // the page reloaded (new language) with a game waiting

// ---------- start-up animation ----------
// Plays at start, or (started by Sunshine) once the Moonlight client has connected, and again on each
// new connection. Ends by opening onto home with the row's entrance.
$('intro').querySelector('.i-word').append(...[...'Dexco'].map((ch) => el('span', null, ch)));
async function intro() {
  if (st.intro) return;
  if (st.settings.intro === false) { st.introPlayed = true; $('intro').hidden = true; return; }
  st.intro = st.introPlayed = true;
  const box = $('intro'), q = (s) => box.querySelector(s);
  box.hidden = false;
  box.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  const E = 'cubic-bezier(.2,.8,.2,1)', SPRING = 'cubic-bezier(.34,1.56,.64,1)';
  const go = (e, kf, o) => e.animate(kf, { fill: 'both', easing: E, ...o });
  go(box, [{ opacity: 1 }], { duration: 1 });
  go(q('.i-glow'), [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 1400 });
  go(q('.i-logo'), [{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 500, delay: 80, easing: SPRING });
  ['.c1', '.c2', '.c3'].forEach((s, i) => go(q(s), [{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 650, delay: 300 + i * 130 }));
  go(q('.i-shine'), [{ transform: 'translateX(-100%)' }, { transform: 'translateX(100%)' }], { duration: 750, delay: 1050, easing: 'ease-in-out' });
  [...q('.i-word').children].forEach((c, i) => go(c, [{ opacity: 0, transform: 'translateY(.8rem)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 500, delay: 1000 + i * 35 }));
  setTimeout(() => sfx('boot'), 300); // the covers start sliding: the recording follows their rhythm
  await new Promise((r) => setTimeout(r, 2500));
  // Out: the logo comes towards you and everything fades onto home.
  $('row').classList.add('enter');
  go(q('.i-logo'), [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.6)', opacity: 0 }], { duration: 600, easing: 'cubic-bezier(.5,0,.75,0)' });
  go(q('.i-word'), [{ opacity: 1 }, { opacity: 0, transform: 'translateY(1rem)' }], { duration: 400 });
  await go(box, [{ opacity: 1 }, { opacity: 0 }], { duration: 650, delay: 250 }).finished.catch(() => {});
  box.hidden = true;
  st.intro = false;
  setTimeout(() => $('row').classList.remove('enter'), 1200);
}
// 'wait': started by Sunshine, the client is still connecting (main sends intro:play; 20 s at most).
settingsRead.then(() => L.introMode?.()).then((m) => { if (m === 'wait') setTimeout(() => st.introPlayed || intro(), 20000); else intro(); }, intro);
L.onIntro?.(() => intro());

// ---------- pad docked / picked up ----------
// On the desktop main fades the whole window ('sleep', 'fade'). With the screen off or the PC asleep, 'cover' hides
// the page behind a line of light, which stays lit however long the monitor takes, then 'wake' opens it.
const wakeGo = (s, kf, o) => $('wake').querySelector(s).animate(kf, { fill: 'both', easing: 'cubic-bezier(.7,0,.2,1)', duration: 520, delay: 140, ...o });
function padCover() {
  if (reduced || st.intro) return;
  $('wake').getAnimations({ subtree: true }).forEach((a) => a.cancel());
  $('wake').hidden = false;
  wakeGo('b', [{ opacity: 0, transform: 'scaleX(0)' }, { opacity: 1, transform: 'scaleX(.6)' }], { duration: 400, delay: 0, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
async function padWake() {
  sfx('wake');
  if (reduced || st.intro) { $('wake').hidden = true; return; }
  if ($('wake').hidden) padCover();
  wakeGo('b', [{ opacity: 1, transform: 'scaleX(.6)' }, { opacity: 1, transform: 'scaleX(.95)', offset: .5 }, { opacity: 0, transform: 'scaleX(1)' }], { duration: 480, delay: 0, easing: 'cubic-bezier(.2,.8,.2,1)' });
  wakeGo('.w-top', [{ transform: 'none' }, { transform: 'translateY(-101%)' }]);
  const a = wakeGo('.w-bot', [{ transform: 'none' }, { transform: 'translateY(101%)' }]);
  await a.finished.catch(() => {});
  if (a.playState === 'finished') $('wake').hidden = true;
}
L.onPadPresence?.((what) => {
  saverWake();
  if (what === 'cover') padCover();
  else if (what === 'wake') padWake();
  else { $('wake').hidden = true; if (what === 'fade') sfx('wake'); }
});

// ---------- idle screensaver ----------
// Left alone on a game (its page, or focused in home): its clips play full screen, muted, one after
// another, with only its logo bottom-left. Games without clips: nothing. Any input ends it.
const CLIP_MAX = 25 * 1000; // long clips are cut
const saver = { t: null, on: false, list: [], i: 0, next: null, cur: 0 };
function saverArm() { clearTimeout(saver.t); const m = st.settings.saverMinutes ?? 10; if (m) saver.t = setTimeout(saverStart, m * 60 * 1000); }
function saverWake() {
  saverArm();
  if (!saver.on) return false;
  saverStop();
  return true;
}
async function saverStart() {
  const view = topView();
  const g = view === 'detail' ? st.cur : view === 'main' ? st.home[st.hIdx] : null;
  if (!g || st.launching || st.busy || st.ask || body.classList.contains('ingame') || document.hidden) return saverArm();
  const clips = (canClip() ? await L.clipsList(g.id).catch(() => []) : []).filter((m) => m.type === 'clip');
  if (!clips.length || topView() !== view) return saverArm();
  for (let i = clips.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [clips[i], clips[j]] = [clips[j], clips[i]]; }
  Object.assign(saver, { on: true, list: clips, i: 0, bad: 0 });
  const t = $('saver-title');
  if (g.images?.logo) { const im = el('img'); im.alt = g.title; im.src = g.images.logo; im.onerror = () => { t.textContent = g.title; }; t.replaceChildren(im); }
  else t.textContent = g.title;
  body.classList.add('saving');
  $('saver').hidden = false;
  requestAnimationFrame(() => $('saver').classList.add('on'));
  saverPlay();
}
function saverPlay() {
  if (!saver.on) return;
  const vids = $('saver').querySelectorAll('video'), v = vids[saver.cur ^ 1], old = vids[saver.cur];
  const clip = saver.list[saver.i++ % saver.list.length];
  clearTimeout(saver.next);
  v.src = clip.url;
  v.onended = v.onerror = () => { if (v.classList.contains('on')) saverPlay(); };
  v.play().then(() => {
    saver.bad = 0;
    v.classList.add('on'); old.classList.remove('on');
    setTimeout(() => { if (!old.classList.contains('on')) { old.pause(); old.removeAttribute('src'); old.load(); } }, 1300);
    saver.cur ^= 1;
    saver.next = setTimeout(saverPlay, Math.min(CLIP_MAX, (v.duration || 30) * 1000 - 1200));
  }, () => {
    if (!saver.on) return;
    if (++saver.bad < saver.list.length) saver.next = setTimeout(saverPlay, 500); else saverStop(); // none can play
  });
}
function saverStop() {
  saver.on = false;
  clearTimeout(saver.next);
  body.classList.remove('saving');
  $('saver').classList.remove('on');
  setTimeout(() => {
    if (saver.on) return;
    $('saver').hidden = true;
    for (const v of $('saver').querySelectorAll('video')) { v.classList.remove('on'); v.pause(); v.removeAttribute('src'); v.load(); }
  }, 1200);
}
for (const ev of ['mousedown', 'wheel']) addEventListener(ev, () => saverWake(), { capture: true, passive: true });
saverArm();

L.onPadBack?.(() => { if (topView() === 'panel') back(); }); // main's pad reader, while the panel page has the focus

// ---------- integration panels ----------
// The integration's web page in a native view main lays over #pn-frame.
const pnRect = () => { const r = $('pn-frame').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };
async function openPanel(id) {
  const p = st.panels.find((x) => x.id === id);
  if (!p || st.busy || !['main', 'library', 'detail'].includes(topView())) return;
  st.panel = id;
  $('pn-title').textContent = p.title;
  $('pn-ico').textContent = [...p.title][0] || '?';
  $('panel').hidden = false;
  await openView('panel');
  if (topView() === 'panel' && st.panel === id) await L.panelShow(id, pnRect());
}
new ResizeObserver(() => { if (topView() === 'panel' && !st.busy) L.panelBounds?.(pnRect()); }).observe($('pn-frame'));
function topFocus(i) {
  const b = [...$('pn-btns').children];
  st.top = i < 0 || !b.length ? -1 : clamp(i, b.length);
  b.forEach((x, k) => x.classList.toggle('focus', k === st.top));
  if (st.top >= 0) { $('row').children[st.hIdx]?.classList.remove('focus'); b[st.top].focus({ preventScroll: true }); }
}
function panelsStatus(list) {
  st.panels = Array.isArray(list) ? list : [];
  $('pn-btns').replaceChildren(...st.panels.map((p) => {
    const b = el('button', 'pn-btn');
    b.tabIndex = -1;
    b.title = p.badge ? t('{title} · {n} non letti', { title: p.title, n: p.badge }) : p.title;
    b.setAttribute('aria-label', b.title);
    b.append(el('span', 'pn-ico', [...p.title][0] || '?'));
    const n = el('b', 'pn-badge', p.badge > 9 ? '9+' : String(p.badge || ''));
    n.hidden = !p.badge;
    b.append(n);
    b.onclick = () => openPanel(p.id);
    return b;
  }));
  if (st.top >= 0) topFocus(st.top);
  // The integration went away (disabled, failed) while its page was open.
  if (topView() === 'panel' && !st.panels.some((p) => p.id === st.panel)) back();
}
L.onPanels?.(panelsStatus);
L.panelsStatus?.().then(panelsStatus, () => {});

// ---------- updates ----------
// Main checks GitHub at start; a new version is offered once the start-up animation is over.
const upd = { manual: false, installing: false };
L.onUpdate?.(async (type, d) => {
  if (type === 'available') {
    while (st.intro || st.ask) await new Promise((r) => setTimeout(r, 300));
    const n = d.notes || '', notes = n.length > 600 ? n.slice(0, n.lastIndexOf('\n', 600)) + '\n…' : n; // whole lines
    const text = t('Dexco {v} è pronto. Novità:', { v: d.version }) + '\n\n' + notes;
    if (await ask(t('Aggiornamento disponibile'), text, t('Aggiorna ora e riavvia'))) { upd.installing = d.canInstall; L.updateInstall(); }
  } else if (type === 'progress') $('status').textContent = t('Scaricamento aggiornamento… {p}%', { p: d });
  else if (type === 'error' && upd.installing) { upd.installing = false; $('status').textContent = ''; toast(t('Scaricamento dell’aggiornamento non riuscito.')); }
  else if (upd.manual) toast(type === 'none' ? t('Dexco è aggiornato.') : t('Controllo aggiornamenti non riuscito.'), type === 'none' ? 'ok' : 'error');
  if (type !== 'progress') upd.manual = false;
});
