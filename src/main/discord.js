// Discord inside the launcher: the official web client (discord.com/app) in a WebContentsView that the
// launcher window or the in-game overlay hosts (one instance, moved between them, so it keeps its state).
// Login happens on Discord's own page; the session is kept in its own partition ("persist:discord").
// While linked it stays loaded in the background: the unread count in its title drives our notifications.
const { WebContentsView, session, shell } = require('electron');

const PARTITION = 'persist:discord';
const APP_URL = 'https://discord.com/app';
const BLURPLE = { accent: '#7289ff', bg: '#11131c' };

let view = null;
let host = null; // window the view is shown in, or null
let unread = 0;
let linked = false;
let hooks = { onUnread: () => {}, onLinked: () => {} };

function ensure() {
  if (view) return view;
  const ses = session.fromPartition(PARTITION);
  // Plain Chrome user agent: Discord's web client checks the browser.
  ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|arcova|Arcova)\/\S+/g, ''), 'it-IT,it,en');
  // Microphone/camera for calls, clipboard; no web notifications (ours are shown instead).
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(['media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'].includes(perm)));
  view = new WebContentsView({ webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  view.setBackgroundColor('#1a1b1e');
  view.setBorderRadius?.(18);
  const wc = view.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!/^https:\/\/([a-z0-9-]+\.)?discord\.com\//.test(url)) { e.preventDefault(); shell.openExternal(url); } });
  // Title "(3) Discord | ..." = 3 unread mentions/DMs.
  wc.on('page-title-updated', (_e, title) => {
    const n = Number(title.match(/^\((\d+)\)/)?.[1] || 0);
    if (n !== unread) { const before = unread; unread = n; hooks.onUnread(n, before); }
  });
  const checkLogin = () => {
    const url = wc.getURL(); // in: any /channels/ page; out: the login pages; elsewhere unchanged
    const now = /discord\.com\/channels\//.test(url) ? true : /discord\.com\/(login|register)/.test(url) ? false : linked;
    if (now !== linked) { linked = now; hooks.onLinked(now); }
  };
  wc.on('did-navigate', checkLogin);
  wc.on('did-navigate-in-page', checkLogin);
  wc.on('render-process-gone', () => { const v = view; view = null; detach(); v?.webContents.close?.(); });
  wc.loadURL(APP_URL);
  return view;
}

function detach() {
  if (host && view && !host.isDestroyed()) host.contentView.removeChildView(view);
  host = null;
}

// Shows Discord in a window, at bounds (DIP, relative to the window's content). Focuses it for typing.
function show(win, b) {
  ensure();
  if (host !== win) { detach(); win.contentView.addChildView(view); host = win; }
  setBounds(b);
  view.webContents.focus();
  if (unread) { unread = 0; hooks.onUnread(0, 0); } // seen
}
function setBounds(b) {
  if (!view || !b) return;
  view.setBounds({ x: Math.round(b.x), y: Math.round(b.y), width: Math.max(1, Math.round(b.width)), height: Math.max(1, Math.round(b.height)) });
}
function hide(win) { if (!win || host === win) detach(); }

async function logout() {
  detach();
  if (view) { view.webContents.close?.(); view = null; }
  await session.fromPartition(PARTITION).clearStorageData();
  linked = false; unread = 0;
  hooks.onLinked(false);
}

module.exports = {
  init: (h) => { hooks = { ...hooks, ...h }; },
  start: ensure, // load in the background (when already linked)
  show, hide, setBounds, logout,
  isShownIn: (win) => !!view && host === win,
  status: () => ({ linked, unread }),
  palette: BLURPLE,
};
