'use strict';
// In-game overlay page. Opened by main ('open' with the game info), driven by main's XInput reader ('nav'),
// the keyboard, the mouse, and non-XInput controllers through the Gamepad API.
const $ = (id) => document.getElementById(id);
const L = window.launcher;
const body = document.body;
const o = { info: null, view: 'menu', i: 0, a: 0, c: 0, m: 0, vol: null, closing: false, panel: null, panels: [] };
const items = () => [...$('menu').children];
const achs = () => [...$('o-ach-list').querySelectorAll('.ach')];
const btns = () => [...$('confirm').querySelectorAll('.btn')];
const mItems = () => [...$('m-actions').children, ...$('m-grid').children]; // two buttons, then the tiles (2 columns)
const focused = () => items().filter((b) => !b.hidden)[o.i];
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const bgUrl = (u) => `url("${u.replace(/\\/g, '/').replace(/"/g, '%22')}")`;
const clamp = (i, n) => Math.max(0, Math.min(n - 1, i));
function hours(m) { return m < 60 ? t('{n} min', { n: m }) : t('{n} ore', { n: (m / 60).toLocaleString(locale(), { maximumFractionDigits: 1 }) }); }

// Side card (achievements, Medal) going away: back under the menu card, or down off screen when
// the whole overlay closes. Every open starts from the menu alone.
function hideSide(e, down) {
  if (e.hidden || e.dataset.leaving) return;
  if (reducedMotion) { e.hidden = true; return; }
  e.dataset.leaving = '1';
  // Closing the overlay: the card dematerializes (swells a little, brightens, blurs out), console-style.
  const frames = down
    ? [{ opacity: 1, transform: 'none', filter: 'none' }, { opacity: .6, transform: 'scale(1.03)', filter: 'blur(4px) brightness(1.4)', offset: .4 },
      { opacity: 0, transform: 'scale(1.08)', filter: 'blur(18px) brightness(1.8)' }]
    : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-55%) scale(.88)' }];
  e.animate(frames, { duration: down ? 380 : 240, easing: down ? 'ease-out' : 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' })
    .finished.catch(() => {}).then(() => { if (!e.dataset.leaving) return; delete e.dataset.leaving; e.hidden = true; e.getAnimations().forEach((a) => a.cancel()); });
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function showSide(e) { e.getAnimations().forEach((a) => a.cancel()); delete e.dataset.leaving; e.hidden = false; }
function resetSides() {
  L.discordHide?.(); L.panelHide?.(); o.panel = null;
  for (const e of [$('ach'), $('media'), $('dc'), $('pn')]) { e.getAnimations().forEach((a) => a.cancel()); delete e.dataset.leaving; e.hidden = true; }
}

function open(info) {
  o.info = info; o.closing = false;
  resetSides();
  if (info.palette) { body.style.setProperty('--accent', info.palette.accent); body.style.setProperty('--bg', info.palette.bg); }
  const img = info.images;
  $('art-bg').style.backgroundImage = img.hero || img.cover ? bgUrl(img.hero || img.cover) : 'none';
  const t = $('o-title');
  if (img.logo) { const im = el('img'); im.alt = info.title; im.src = img.logo; im.onerror = () => { t.textContent = info.title; }; t.replaceChildren(im); }
  else t.textContent = info.title;
  session();
  const a = info.stats.achievements;
  $('o-ach-count').textContent = a?.total ? `${a.unlocked}/${a.total}` : '';
  $('menu').querySelector('[data-act="close"]').hidden = !info.canClose;
  $('menu').querySelector('[data-act="library"]').hidden = !!info.away; // already there
  $('menu').querySelector('[data-act="volume"]').hidden = info.volume == null; // no audio session (yet)
  if (info.volume != null) showVol(info.volume);
  $('menu').querySelector('[data-act="media"]').hidden = !info.medal;
  if (info.medal) { $('k-clip').textContent = info.medal.clip || ''; $('k-shot').textContent = info.medal.shot || ''; }
  $('viewer').hidden = true; $('viewer').replaceChildren();
  $('confirm').hidden = true;
  o.view = 'menu';
  focusItem(0, true);
  requestAnimationFrame(() => body.classList.add('on'));
  sfx('ok');
}
function session() {
  if (!o.info) return;
  const mins = Math.max(0, Math.round((Date.now() - o.info.startedAt) / 60000));
  const total = o.info.stats.playtimeMinutes;
  const s = $('o-session');
  s.replaceChildren(el('span', null, t('In gioco da ')), el('b', null, hours(mins)));
  if (total > 0) s.append(el('span', null, ' · '), el('b', null, hours(total)), el('span', null, t(' in totale')));
}
function close() {
  if (o.closing) return;
  o.closing = true;
  sfx('back');
  body.classList.remove('on');
  L.discordHide?.(); L.panelHide?.(); // native views: gone at once, their cards dematerialize
  hideSide($('ach'), true); hideSide($('media'), true); hideSide($('dc'), true); hideSide($('pn'), true); $('confirm').hidden = true;
  $('viewer').hidden = true; $('viewer').replaceChildren(); // stops a playing clip
  setTimeout(() => L.overlayHidden(), 380); // after the slide-out
}

function focusItem(i, quiet) {
  const list = items().filter((b) => !b.hidden);
  i = (i + list.length) % list.length;
  if (!quiet && i !== o.i) sfx('move');
  o.i = i;
  list.forEach((b, k) => b.classList.toggle('focus', k === i));
  list[i].focus({ preventScroll: true });
  list[i].scrollIntoView({ block: 'nearest' }); // the menu scrolls when it is taller than the card
}
function choose(act, id) {
  if (act === 'resume') return L.resumeGame(); // also brings the game back when the launcher is in front
  if (act === 'library') { sfx('ok'); return L.toLibrary(); }
  // One side card at a time (with the mouse another menu item can be clicked while one is open).
  const SIDE = { ach: 'ach', media: 'media', discord: 'dc', panel: 'pn' };
  if (SIDE[act]) {
    if (o.view === act && (act !== 'panel' || o.panel === id)) return; // already open
    for (const [k, side] of Object.entries(SIDE)) {
      if ($(side).hidden || (k === act && k !== 'panel')) continue;
      if (k === 'discord') L.discordHide?.();
      if (k === 'panel') { L.panelHide?.(); o.panel = null; }
      if (k !== act) hideSide($(side));
      $('viewer').hidden = true; $('viewer').replaceChildren();
    }
    return act === 'ach' ? showAch() : act === 'media' ? showMedia() : act === 'panel' ? showPanel(id) : showDiscord();
  }
  if (act === 'volume') return;
  if (act === 'close') { sfx('ok'); o.view = 'confirm'; $('c-title').textContent = `Chiudere ${o.info.title}?`; $('confirm').hidden = false; focusBtn(0, true); }
}

// Discord: the card slides out, then main lays the web client over its frame (and gives it the keys).
function showDiscord() {
  sfx('ok');
  o.view = 'discord';
  showSide($('dc'));
  setTimeout(() => {
    if (o.view !== 'discord' || o.closing) return;
    const r = $('dc-frame').getBoundingClientRect();
    L.discordShow?.({ x: r.left, y: r.top, width: r.width, height: r.height });
  }, 430);
}
function closeDiscord() { sfx('back'); L.discordHide?.(); hideSide($('dc')); o.view = 'menu'; focusItem(o.i, true); }
function discordBadge(s) { const n = s?.unread || 0; $('o-dc').hidden = !n; $('o-dc').textContent = n > 9 ? '9+' : String(n); }
L.onDiscord?.((type, data) => { if (type === 'status') discordBadge(data); });
L.discordStatus?.().then(discordBadge, () => {});

// Integration panels: one menu item each (after Discord), with its unread badge; the page opens in a card
// the same way as Discord.
function panelItems(list) {
  o.panels = Array.isArray(list) ? list : [];
  const cur = focused(), curId = cur?.dataset.act === 'panel' ? cur.dataset.id : null; // kept across the rebuild
  for (const b of $('menu').querySelectorAll('[data-act="panel"]')) b.remove();
  const after = $('menu').querySelector('[data-act="discord"]');
  after.after(...o.panels.map((p) => {
    const b = el('button', 'item');
    b.dataset.act = 'panel'; b.dataset.id = p.id;
    b.append(el('i', 'ico pn-ico', [...p.title][0] || '?'), document.createTextNode(p.title));
    const n = el('span', 'val dc-n', p.badge > 9 ? '9+' : String(p.badge || ''));
    n.hidden = !p.badge;
    b.append(n);
    return b;
  }));
  if (o.view === 'panel' && !o.panels.some((p) => p.id === o.panel)) closePanel(); // gone (disabled, failed)
  if (o.info && cur) {
    const list = items().filter((b) => !b.hidden);
    let i = curId ? list.findIndex((b) => b.dataset.act === 'panel' && b.dataset.id === curId) : list.indexOf(cur);
    if (i < 0) i = Math.min(o.i, list.length - 1); // its panel went away: stay near where it was
    if (o.view === 'menu') focusItem(i, true);
    else { o.i = i; list.forEach((b, k) => b.classList.toggle('focus', k === i)); } // a card (maybe a page) has the keyboard
  }
}
function showPanel(id) {
  const p = o.panels.find((x) => x.id === id);
  if (!p) return;
  sfx('ok');
  o.view = 'panel'; o.panel = id;
  $('pn-title').textContent = p.title;
  showSide($('pn'));
  setTimeout(() => {
    if (o.view !== 'panel' || o.panel !== id || o.closing) return;
    const r = $('pn-frame').getBoundingClientRect();
    L.panelShow?.(id, { x: r.left, y: r.top, width: r.width, height: r.height });
  }, 430);
}
function closePanel() { sfx('back'); L.panelHide?.(); hideSide($('pn')); o.view = 'menu'; o.panel = null; focusItem(o.i, true); }
L.onPanels?.(panelItems);
L.panelsStatus?.().then(panelItems, () => {});

async function showAch() {
  sfx('ok');
  o.view = 'ach';
  showSide($('ach'));
  $('o-ach-list').replaceChildren(el('p', 'empty', t('Caricamento obiettivi…')));
  let list = [];
  try { list = (await L.gameDetails(o.info.id))?.achievements || []; } catch { /* none */ }
  list = [...list.filter((a) => a.unlocked).sort((a, b) => (b.unlockedAt || '').localeCompare(a.unlockedAt || '')), ...list.filter((a) => !a.unlocked)];
  $('o-ach-count2').textContent = list.length ? `${list.filter((a) => a.unlocked).length}/${list.length}` : '';
  if (!list.length) { $('o-ach-list').replaceChildren(el('p', 'empty', t('Nessun obiettivo disponibile per questo gioco.'))); return; }
  $('o-ach-list').replaceChildren(...list.map((a, i) => {
    const r = el('div', 'ach' + (a.unlocked ? '' : ' locked') + (a.hidden && !a.unlocked ? ' secret' : ''));
    if (a.icon) { const im = el('img'); im.loading = 'lazy'; im.alt = ''; im.src = a.icon; im.onerror = () => im.replaceWith(el('div', 'ico')); r.append(im); } else r.append(el('div', 'ico'));
    const box = el('div'); box.append(el('b', null, a.name), el('p', null, a.description || (a.hidden ? t('Obiettivo segreto') : '')));
    if (a.unlockedAt) box.append(el('small', null, t('Sbloccato il {date}', { date: new Date(a.unlockedAt).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }) })));
    r.append(box);
    r.onmouseenter = () => focusAch(i, true);
    return r;
  }));
  focusAch(0, true);
}
// Game volume, 0-100 in steps of 10.
function showVol(v) {
  o.vol = v;
  $('o-vol').textContent = `${v}%`;
  $('o-vbar').style.width = `${v}%`;
}
function changeVol(d) {
  if (o.vol == null) return;
  const v = Math.max(0, Math.min(100, Math.round((o.vol + d) / 10) * 10));
  if (v === o.vol) return;
  sfx('move');
  showVol(v);
  L.setVolume(v);
}

// Medal: save a clip / screenshot, browse this game's ones.
async function showMedia() {
  sfx('ok');
  o.view = 'media';
  showSide($('media'));
  $('m-note').hidden = true;
  $('m-grid').replaceChildren(el('p', 'empty', t('Caricamento…')));
  focusMedia(0, true);
  let list = [];
  try { list = await L.medalList(); } catch { /* none */ }
  $('m-count').textContent = list.length ? String(list.length) : '';
  if (!list.length) { $('m-grid').replaceChildren(el('p', 'empty', t('Nessuna clip o screenshot di questo gioco.'))); return; }
  $('m-grid').replaceChildren(...list.map((m, i) => {
    const t = el('div', 'tile ' + m.type);
    if (m.thumb) t.style.backgroundImage = bgUrl(m.thumb);
    t.append(el('span', 'tag', m.type === 'clip' ? t('Clip') : t('Screenshot')));
    t.dataset.url = m.url; t.dataset.type = m.type;
    t.onclick = () => { focusMedia(2 + i, true); view(t); };
    return t;
  }));
  focusMedia(o.m, true);
}
function focusMedia(i, quiet) {
  const list = mItems().filter((x) => !x.matches('p'));
  if (!list.length) return;
  i = clamp(i, list.length);
  if (!quiet && i !== o.m) sfx('move');
  o.m = i;
  list.forEach((x, k) => x.classList.toggle('focus', k === i));
  list[i].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
async function capture(kind) {
  const key = kind === 'clip' ? o.info.medal.clip : o.info.medal.shot;
  if (!key) {
    sfx('error');
    $('m-note').textContent = t('Imposta il tasto screenshot di Medal nelle impostazioni del launcher (lo stesso che usi in Medal).');
    $('m-note').hidden = false;
    return;
  }
  sfx('ok');
  await L.medalCapture(kind); // main closes the overlay first, then presses Medal's hotkey
}
function view(tile) {
  sfx('ok');
  const v = $('viewer');
  let m;
  if (tile.dataset.type === 'clip') { m = el('video'); m.src = tile.dataset.url; m.controls = true; m.autoplay = true; }
  else { m = el('img'); m.alt = ''; m.src = tile.dataset.url; }
  v.replaceChildren(m);
  v.hidden = false;
  o.view = 'viewer';
}
function closeViewer() { sfx('back'); $('viewer').hidden = true; $('viewer').replaceChildren(); o.view = 'media'; }
$('m-actions').addEventListener('click', (e) => { const b = e.target.closest('.mbtn'); if (b) capture(b.dataset.cap); });
$('viewer').addEventListener('click', (e) => { if (e.target === $('viewer')) closeViewer(); });

function focusAch(i, quiet) {
  const list = achs();
  if (!list.length) return;
  i = clamp(i, list.length);
  if (!quiet && i !== o.a) sfx('move');
  o.a = i;
  list.forEach((x, k) => x.classList.toggle('focus', k === i));
  list[i].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function closeMedia() { sfx('back'); hideSide($('media')); o.view = 'menu'; focusItem(o.i, true); }
function focusBtn(i, quiet) {
  const list = btns();
  i = clamp(i, list.length);
  if (!quiet && i !== o.c) sfx('move');
  o.c = i;
  list.forEach((b, k) => b.classList.toggle('focus', k === i));
  list[i].focus({ preventScroll: true });
}
async function confirmed(yes) {
  if (!yes) { sfx('back'); $('confirm').hidden = true; o.view = 'menu'; focusItem(o.i, true); return; }
  sfx('ok');
  o.closing = true;
  body.classList.remove('on');
  $('confirm').hidden = true;
  await L.closeGame();
  L.overlayHidden();
}

function act(a) {
  if (!o.info || o.closing) return;
  if (o.view === 'confirm') {
    if (a === 'left' || a === 'right') focusBtn(o.c + (a === 'left' ? -1 : 1));
    else if (a === 'ok') confirmed(o.c === 1);
    else if (a === 'back') confirmed(false);
  } else if (o.view === 'viewer') {
    if (a === 'back' || a === 'ok') closeViewer();
  } else if (o.view === 'media') {
    const list = mItems().filter((x) => !x.matches('p'));
    if (a === 'left' || a === 'right') { if (a === 'left' && o.m % 2 === 0) { closeMedia(); return; } focusMedia(o.m + (a === 'left' ? -1 : 1)); }
    else if (a === 'up' || a === 'down') focusMedia(o.m + (a === 'up' ? -2 : 2));
    else if (a === 'ok') { const x = list[o.m]; if (x?.classList.contains('mbtn')) capture(x.dataset.cap); else if (x) view(x); }
    else if (a === 'back') closeMedia();
  } else if (o.view === 'discord') {
    if (a === 'back' || a === 'left') closeDiscord(); // pad only: the keyboard is Discord's
  } else if (o.view === 'panel') {
    if (a === 'back' || a === 'left') closePanel(); // pad only: the keyboard is the page's
  } else if (o.view === 'ach') {
    if (a === 'up' || a === 'down') focusAch(o.a + (a === 'up' ? -1 : 1));
    else if (a === 'back' || a === 'left') { sfx('back'); hideSide($('ach')); o.view = 'menu'; focusItem(o.i, true); }
  } else {
    const cur = focused()?.dataset.act;
    if (a === 'up' || a === 'down') focusItem(o.i + (a === 'up' ? -1 : 1));
    else if ((a === 'left' || a === 'right') && cur === 'volume') changeVol(a === 'left' ? -10 : 10);
    else if (a === 'ok' || (a === 'right' && (cur === 'ach' || cur === 'media' || cur === 'discord' || cur === 'panel'))) choose(cur, focused()?.dataset.id);
    else if (a === 'back') L.overlayHide();
  }
}

L.onOverlay((type, data) => {
  if (type === 'open') open(data);
  else if (type === 'close') close();
  else if (type === 'nav') { setInput('pad'); act(data); }
});

// Keyboard and mouse
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', ' ': 'ok', Escape: 'back', Backspace: 'back' };
addEventListener('keydown', (e) => { const a = KEYS[e.key]; if (!a) return; e.preventDefault(); setInput('kb'); act(a); });
function setInput(mode) { body.dataset.input = mode; body.classList.toggle('nocursor', mode === 'pad'); }
addEventListener('mousemove', () => setInput('mouse'));
$('menu').addEventListener('click', (e) => {
  const d = e.target.closest('.arr')?.dataset.d;
  if (d) { e.stopPropagation(); changeVol(Number(d)); }
}, true);
$('menu').addEventListener('wheel', (e) => { if (e.target.closest('[data-act="volume"]')) changeVol(e.deltaY < 0 ? 10 : -10); }, { passive: true });
$('menu').addEventListener('click', (e) => { if (e.target.closest('.arr')) return; const b = e.target.closest('.item'); if (b && o.view !== 'confirm') { o.i = items().filter((x) => !x.hidden).indexOf(b); choose(b.dataset.act, b.dataset.id); } });
$('menu').addEventListener('mouseover', (e) => { const b = e.target.closest('.item'); if (b && o.view === 'menu') focusItem(items().filter((x) => !x.hidden).indexOf(b), true); });
$('confirm').addEventListener('click', (e) => { const b = e.target.closest('.btn'); if (b) confirmed(b.dataset.c === 'yes'); else if (e.target === $('confirm')) confirmed(false); });
$('scrim').addEventListener('click', () => { if (o.view === 'menu') L.overlayHide(); });

// Controllers that are not XInput (e.g. PlayStation): Xbox pads already arrive from main as 'nav'.
const BTN = { 0: 'ok', 1: 'back', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const held = new Set();
(function poll() {
  requestAnimationFrame(poll);
  const down = new Set();
  for (const p of navigator.getGamepads?.() || []) {
    if (!p || /xinput|xbox/i.test(p.id)) continue;
    for (const [i, a] of Object.entries(BTN)) if (p.buttons[i]?.pressed) down.add(a);
  }
  for (const a of down) if (!held.has(a)) { setInput('pad'); act(a); }
  held.clear(); down.forEach((a) => held.add(a));
})();

setInterval(() => {
  $('o-clock').textContent = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  session();
}, 10000);
$('o-clock').textContent = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
