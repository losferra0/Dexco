'use strict';
// Notification cards, shown one after another (6 s each), then main hides the window.
const L = window.launcher;
const queue = [];
let showing = false;
const dur = (n) => n.ms || 6000;
const ICONS = {
  ach: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16 6h3.5v1.5A3.5 3.5 0 0 1 16 11M12 13v4M8.5 20h7M10 17h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  discord: '<path d="M8.5 6.5c-1.6.3-3 .8-4.2 1.6C2.9 11.7 2.6 15 3 18.2c1.6 1.2 3.2 1.9 4.7 2.3l1-1.8c-.6-.2-1.2-.5-1.7-.9M15.5 6.5c1.6.3 3 .8 4.2 1.6 1.4 3.6 1.7 6.9 1.3 10.1-1.6 1.2-3.2 1.9-4.7 2.3l-1-1.8c.6-.2 1.2-.5 1.7-.9M7 17.1c3.2 1.6 6.8 1.6 10 0M8.6 7.2c2.3-.6 4.5-.6 6.8 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9.3" cy="13" r="1.4" fill="currentColor"/><circle cx="14.7" cy="13" r="1.4" fill="currentColor"/>',
  remind: '<circle cx="12" cy="13" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 9v4l2.5 2M9.5 2.5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
};
const bgUrl = (u) => `url("${u.replace(/\\/g, '/').replace(/"/g, '%22')}")`;
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

// Discord message card: who, where, what.
function dcCard(n) {
  const integ = n.kind === 'integration'; // same layout, without the Discord logo
  const c = el('div', integ ? 'note dc int' : 'note dc');
  c.style.setProperty('--t', dur(n) + 'ms');
  const h = el('header');
  if (!integ) h.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.3 5.6A16.5 16.5 0 0 0 15.2 4.3l-.5 1a15 15 0 0 0-5.4 0l-.5-1a16.5 16.5 0 0 0-4.1 1.3C2.1 9.5 1.4 13.3 1.8 17a16.6 16.6 0 0 0 5 2.5l1.1-1.7a10.7 10.7 0 0 1-1.7-.8l.4-.3a11.8 11.8 0 0 0 10.8 0l.4.3c-.5.3-1.1.6-1.7.8l1.1 1.7a16.6 16.6 0 0 0 5-2.5c.5-4.3-.8-8-2.9-11.4zM8.7 14.8c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2z" fill="currentColor"/></svg>';
  h.append(...(integ ? [] : [el('span', null, 'Discord')]), el('span', 'where', n.where || ''));
  const av = el('div', 'av');
  const letter = () => el('span', 'letter', (n.title || '?').trim()[0]?.toUpperCase() || '?');
  if (n.logo && !integ) { const l = letter(); l.innerHTML = h.querySelector('svg').outerHTML; av.append(l); av.classList.add('logo'); }
  else if (n.icon) { const im = el('img'); im.alt = ''; im.src = n.icon; im.onerror = () => im.replaceWith(letter()); av.append(im); } else av.append(letter());
  const t = el('div');
  t.append(el('b', null, n.title));
  if (n.text) t.append(el('p', null, n.text));
  const m = el('div', 'msg'); m.append(av, t);
  c.append(h, m);
  return c;
}

function card(n) {
  if (n.kind === 'discord' || n.kind === 'integration') return dcCard(n);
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
  sfx(n.kind === 'ach' ? 'unlock' : n.kind === 'discord' || n.kind === 'integration' ? 'message' : 'remind');
  await new Promise((r) => setTimeout(r, dur(n)));
  c.classList.add('out');
  await new Promise((r) => setTimeout(r, 400));
  c.remove();
  showing = false;
  next();
}

L.onNotify((n) => { queue.push(n); next(); });
