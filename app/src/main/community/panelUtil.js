'use strict';
// Pure helpers for integration panels (panels.js): which URLs a panel may load and navigate to, which
// links may go to the browser, and the unread count in a page title. Node only, no Electron.
const path = require('path');
const { fileURLToPath } = require('url');

function parse(u) { try { return new URL(String(u)); } catch { return null; } }

function insideDir(u, dir) {
  if (!dir) return false;
  let p;
  try { p = fileURLToPath(u); } catch { return false; }
  const rel = path.relative(path.resolve(dir), path.resolve(p));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// A panel's start URL: https (no user:password@), or, in smoke runs only, a file inside the integration's folder.
function panelUrlOk(url, { smoke = false, dir = null } = {}) {
  const u = parse(url);
  if (!u) return false;
  if (u.protocol === 'https:') return !!u.hostname && !u.username && !u.password;
  return !!smoke && u.protocol === 'file:' && !u.host && insideDir(u, dir);
}

// Navigation inside a panel: https to the start URL's host (same port) or one of its subdomains. A file
// panel (smoke) stays inside its folder.
function navAllowed(target, start, { dir = null } = {}) {
  const t = parse(target), s = parse(start);
  if (!t || !s) return false;
  if (s.protocol === 'file:') return t.protocol === 'file:' && !t.host && insideDir(t, dir);
  if (s.protocol !== 'https:' || t.protocol !== 'https:' || t.port !== s.port || t.username || t.password) return false;
  const th = t.hostname.toLowerCase(), sh = s.hostname.toLowerCase();
  return th === sh || th.endsWith('.' + sh);
}

// Links leaving the panel go to the browser only when they are plain web links.
function externalOk(url) {
  const u = parse(url);
  return !!u && (u.protocol === 'http:' || u.protocol === 'https:');
}

// "(3) Inbox" = 3 unread.
function titleBadge(title) {
  const m = /^\s*\((\d{1,6})\)/.exec(String(title || ''));
  return m ? Math.min(9999, Number(m[1])) : 0;
}

module.exports = { panelUrlOk, navAllowed, externalOk, titleBadge };
