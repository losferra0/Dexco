'use strict';
// Notification cards, shown one after another (6 s each), then main hides the window.
const L = window.launcher;
const queue = [];
let showing = false;
const dur = (n) => n.ms || 6000;
const ICONS = {
  ach: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16 6h3.5v1.5A3.5 3.5 0 0 1 16 11M12 13v4M8.5 20h7M10 17h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  remind: '<circle cx="12" cy="13" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 9v4l2.5 2M9.5 2.5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
};
ICONS.clip = '<rect x="3" y="6.5" width="13" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 10.5l4.5-2.5v8L16 13.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>';
const bgUrl = (u) => `url("${u.replace(/\\/g, '/').replace(/"/g, '%22')}")`;
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

// Message card (integrations, local notifications): who, where, what.
function dcCard(n) {
  const c = el('div', 'note dc int');
  c.style.setProperty('--t', dur(n) + 'ms');
  const h = el('header');
  h.append(el('span', 'where', n.where || ''));
  const av = el('div', 'av');
  const letter = () => el('span', 'letter', (n.title || '?').trim()[0]?.toUpperCase() || '?');
  if (n.icon) { const im = el('img'); im.alt = ''; im.src = n.icon; im.onerror = () => im.replaceWith(letter()); av.append(im); } else av.append(letter());
  const t = el('div');
  t.append(el('b', null, n.title));
  if (n.text) t.append(el('p', null, n.text));
  const m = el('div', 'msg'); m.append(av, t);
  c.append(h, m);
  return c;
}

function card(n) {
  if (n.kind === 'integration') return dcCard(n);
  const c = el('div', 'note');
  c.style.setProperty('--t', dur(n) + 'ms');
  if (n.palette) { c.style.setProperty('--accent', n.palette.accent); c.style.setProperty('--bg', n.palette.bg); }
  const art = el('div', 'art');
  if (n.art) art.style.backgroundImage = bgUrl(n.art);
  c.append(art);
  if (n.icon) {
    const im = el('img', 'ico'); im.alt = ''; im.src = n.icon;
    im.onerror = () => im.replaceWith(glyph(n.kind));
    c.append(im);
  } else c.append(glyph(n.kind));
  const t = el('div');
  t.append(el('small', null, n.label), el('b', null, n.title));
  if (n.text) t.append(el('p', null, n.text));
  c.append(t);
  return c;
}
function glyph(kind) {
  const g = el('div', 'ico glyph');
  g.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[kind] || ICONS.ach}</svg>`;
  return g;
}

async function next() {
  if (showing) return;
  const n = queue.shift();
  if (!n) { L.notifyIdle(); return; }
  showing = true;
  const c = card(n);
  const stack = document.getElementById('stack');
  stack.dataset.pos = n.pos || 'tr';
  stack.append(c);
  sfx(n.sound || (n.kind === 'ach' ? 'unlock' : n.kind === 'integration' ? 'message' : 'remind'));
  await new Promise((r) => setTimeout(r, dur(n)));
  c.classList.add('out');
  await new Promise((r) => setTimeout(r, 400));
  c.remove();
  showing = false;
  next();
}

L.onNotify((n) => { queue.push(n); next(); });
