'use strict';
// Web panels of integrations (permissions.panel): the service's own page in a WebContentsView, like
// discord.js, hosted by the launcher window or the in-game overlay (one view per panel, moved between
// them so it keeps its state). Each panel has its own session ("persist:panel-<id>"; in memory under
// smoke) where every permission request is denied. Navigation stays on the start URL's host and its
// subdomains; other web links go to the browser, anything else is dropped. Unread count: "(n)" in the
// page title, unless the integration sets it with dexco.panel.badge (setBadge).
const { WebContentsView, session, shell } = require('electron');
const { panelUrlOk, navAllowed, externalOk, titleBadge } = require('./panelUtil');

const EXTERNAL_GAP_MS = 3000; // browser links per panel

let opts = { smoke: false, onChange() {} };
const configured = new WeakSet(); // sessions with one-time listeners
const panels = new Map(); // id -> { id, title, url, dir, view, titleBadge, badge (override or null) }
let shown = null; // { id, win } of the panel on screen, or null

const changed = () => opts.onChange();
const partition = (id) => (opts.smoke ? '' : 'persist:') + 'panel-' + id;

function ensure(p) {
  if (p.view) return p.view;
  const ses = session.fromPartition(partition(p.id));
  ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|dexco|Dexco)\/\S+/g, ''));
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  if (!configured.has(ses)) { configured.add(ses); ses.on('will-download', (e) => e.preventDefault()); } // never a file on disk
  const view = new WebContentsView({ webPreferences: { partition: partition(p.id), sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false } });
  view.setBackgroundColor('#16171b');
  view.setBorderRadius?.(18);
  const wc = view.webContents;
  // A panel loads in the background: it may send the user to the browser only while it is on screen,
  // and at most once every few seconds. Anything else is dropped.
  const outside = (url) => {
    if (!externalOk(url)) return;
    const now = Date.now();
    if (shown?.id !== p.id || now - p.lastExternal < EXTERNAL_GAP_MS) { console.log(`[panel:${p.id}] link esterno ignorato`); return; }
    p.lastExternal = now;
    shell.openExternal(url);
  };
  wc.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  const guard = (e, url) => { if (!navAllowed(url, p.url, { dir: p.dir })) { e.preventDefault(); outside(url); } };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', (e) => { if (e.isMainFrame) guard(e, e.url); });
  wc.on('page-title-updated', (_e, title) => {
    const n = titleBadge(title);
    if (n !== p.titleBadge) { p.titleBadge = n; if (p.badge == null) changed(); }
  });
  wc.on('render-process-gone', () => {
    const v = p.view;
    p.view = null;
    if (shown?.id === p.id) detach();
    try { v?.webContents.close?.(); } catch { /* gone */ }
  });
  p.view = view;
  wc.loadURL(p.url).catch(() => { /* offline or refused: the page shows Chromium's error */ });
  return view;
}

function detach() {
  const s = shown;
  shown = null;
  if (!s) return;
  const p = panels.get(s.id);
  if (!p?.view || !s.win || s.win.isDestroyed()) return;
  const focused = p.view.webContents.isFocused();
  s.win.contentView.removeChildView(p.view);
  if (focused) s.win.webContents.focus(); // or the keyboard would act on nothing
}

function destroy(p) {
  if (shown?.id === p.id) detach();
  const v = p.view;
  p.view = null;
  try { v?.webContents.close?.(); } catch { /* gone */ }
}

// list: [{ id, title, url, dir }] of the running integrations with a panel. New ones load in the
// background (so the unread count works), removed ones and those whose URL changed are closed.
function sync(list) {
  const want = new Map();
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || typeof x.id !== 'string' || !panelUrlOk(x.url, { smoke: opts.smoke, dir: x.dir })) {
      if (x?.id) console.error(`[panel:${x.id}] URL non valido, pannello non creato`);
      continue;
    }
    want.set(x.id, x);
  }
  let diff = false;
  for (const [id, p] of panels) {
    const w = want.get(id);
    if (!w || w.url !== p.url || w.dir !== p.dir) { destroy(p); panels.delete(id); diff = true; }
  }
  for (const [id, w] of want) {
    const p = panels.get(id);
    if (p) { if (p.title !== w.title) { p.title = w.title; diff = true; } continue; }
    const n = { id, title: String(w.title || id), url: w.url, dir: w.dir || null, view: null, titleBadge: 0, badge: null, lastExternal: 0 };
    panels.set(id, n);
    ensure(n);
    diff = true;
  }
  if (diff) changed();
}

// Shows a panel in a window, at bounds (DIP, relative to the window's content), with the keyboard focus.
function show(win, id, b) {
  const p = panels.get(id);
  if (!p || !win || win.isDestroyed()) return false;
  ensure(p);
  if (!shown || shown.id !== id || shown.win !== win) { detach(); win.contentView.addChildView(p.view); shown = { id, win }; }
  setBounds(b);
  p.view.webContents.focus();
  if (p.titleBadge) { p.titleBadge = 0; if (p.badge == null) changed(); } // seen
  return true;
}
function setBounds(b) {
  const p = shown && panels.get(shown.id);
  if (!p?.view || !b) return;
  const n = (v, min) => Math.max(min, Math.round(Number(v) || 0));
  p.view.setBounds({ x: n(b.x, 0), y: n(b.y, 0), width: n(b.width, 1), height: n(b.height, 1) });
}
function hide(win) { if (shown && (!win || shown.win === win)) detach(); }

// The integration's own count (dexco.panel.badge); null goes back to the page title's.
function setBadge(id, n) {
  const p = panels.get(id);
  if (!p) return;
  const v = n == null ? null : Math.max(0, Math.min(9999, Math.floor(Number(n)) || 0));
  if (v !== p.badge) { p.badge = v; changed(); }
}

const status = () => [...panels.values()].map((p) => ({ id: p.id, title: p.title, badge: p.badge ?? p.titleBadge }));

module.exports = {
  init: (o) => { opts = { ...opts, ...o }; },
  sync, show, setBounds, hide, status, setBadge,
  isShownIn: (win) => !!shown && shown.win === win,
  shownId: () => shown?.id || null,
};
