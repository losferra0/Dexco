'use strict';
// Pure permission checks for community integrations. Every request an integration makes
// (files, registry, network, launch, games) goes through these functions. Node only.
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

const BLOCKED_SCHEMES = new Set(['http', 'https', 'file', 'javascript', 'data', 'vbscript']);
const IMAGE_KEYS = ['cover', 'hero', 'logo', 'icon'];

const isStr = (v) => typeof v === 'string' && v.length > 0;
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Expand %VAR% (case-insensitive lookup). null if a variable is missing, the result has
// control characters, or the path is UNC / a device path.
function expandPath(p, env = process.env) {
  if (!isStr(p)) return null;
  const lower = {};
  for (const k of Object.keys(env || {})) lower[k.toLowerCase()] = env[k];
  let missing = false;
  const out = p.replace(/%([^%]+)%/g, (_, name) => {
    const v = lower[name.toLowerCase()];
    if (typeof v !== 'string' || !v) { missing = true; return ''; }
    return v;
  });
  if (missing) return null;
  if (/[\0-\x1f]/.test(out)) return null;
  if (/^[\\/]{2}/.test(out)) return null; // \\server\share, //x, \\?\ and \\.\ device paths
  return out;
}

// Real path of `p` if it lies inside one of `roots` (both expanded and resolved), else null.
function pathAllowed(p, roots) {
  try {
    if (!Array.isArray(roots) || !roots.length) return null;
    const exp = expandPath(p);
    if (!exp || !path.win32.isAbsolute(exp) || !/^[a-zA-Z]:/.test(exp)) return null;
    if (exp.indexOf(':', 2) !== -1) return null; // alternate data streams
    const real = fs.realpathSync.native(exp);
    if (/^[\\/]{2}/.test(real)) return null;
    const lc = path.win32.normalize(real).toLowerCase();
    for (const r of roots) {
      let rr;
      try {
        const re = expandPath(r);
        if (!re) continue;
        rr = path.win32.normalize(fs.realpathSync.native(re)).toLowerCase();
      } catch (e) { continue; }
      const base = rr.replace(/\\+$/, '');
      if (lc === base || lc.startsWith(base + '\\')) return real;
    }
  } catch (e) { /* missing path, bad input */ }
  return null;
}

function normKey(k) { return String(k).toLowerCase().replace(/\\+$/, ''); }

function registryAllowed(key, prefixes) {
  if (!isStr(key) || !Array.isArray(prefixes)) return false;
  const k = normKey(key);
  if (k.split('\\').some((s) => s === '..' || s === '.')) return false;
  for (const p of prefixes) {
    if (!isStr(p)) continue;
    const pre = normKey(p);
    if (!pre) continue;
    if (k === pre || k.startsWith(pre + '\\')) return true;
  }
  return false;
}

function hostAllowed(url, domains) {
  if (!isStr(url) || !Array.isArray(domains)) return false;
  let u;
  try { u = new URL(url); } catch (e) { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  for (const d of domains) {
    if (!isStr(d)) continue;
    const dom = d.toLowerCase().replace(/^\.+|\.+$/g, '');
    if (dom && (host === dom || host.endsWith('.' + dom))) return true;
  }
  return false;
}

function argsOk(a) { return a === undefined || (Array.isArray(a) && a.every((x) => typeof x === 'string')); }

// Returns the launch with target/cwd replaced by their resolved real paths (exe), or null.
function resolveLaunch(launch, perms) {
  if (!isPlainObject(launch) || !isPlainObject(perms) || !isStr(launch.target)) return null;
  if (!argsOk(launch.args)) return null;
  const out = { type: launch.type, target: launch.target };
  if (launch.args !== undefined) out.args = launch.args.slice();
  if (launch.type === 'uri') {
    const m = /^([a-z][a-z0-9+.-]*):/i.exec(launch.target);
    if (!m || /[\0-\x20\x7f]/.test(launch.target)) return null;
    const scheme = m[1].toLowerCase();
    if (scheme.length < 2 || BLOCKED_SCHEMES.has(scheme)) return null; // 1 letter = drive path
    if (scheme === 'exe') return null; // "exe" in launch is the run-programs permission, never a URI scheme
    const ok = Array.isArray(perms.launch) && perms.launch.some((x) => isStr(x) && x.toLowerCase() === scheme);
    return ok ? out : null;
  }
  if (launch.type === 'exe') {
    // Running programs is its own permission ("exe" in launch), on top of the files roots they must sit in.
    if (!Array.isArray(perms.launch) || !perms.launch.includes('exe')) return null;
    const files = perms.files;
    const real = pathAllowed(launch.target, files);
    if (!real || !/\.exe$/i.test(real)) return null; // check the resolved file, not the requested name
    out.target = real;
    if (launch.cwd !== undefined) {
      const cwd = isStr(launch.cwd) ? pathAllowed(launch.cwd, files) : null;
      if (!cwd) return null;
      out.cwd = cwd;
    }
    return out;
  }
  return null;
}

function checkLaunch(launch, perms) { return resolveLaunch(launch, perms) !== null; }

// 'local' (file inside perms.files), 'remote' (https host in perms.network) or null.
function checkImage(url, perms) {
  if (!isStr(url) || !isPlainObject(perms)) return null;
  if (/^[a-zA-Z]:[\\/]/.test(url)) return pathAllowed(url, perms.files) ? 'local' : null;
  if (/^file:/i.test(url)) return localFromFileUrl(url, perms) ? 'local' : null;
  return hostAllowed(url, perms.network) ? 'remote' : null;
}

function localFromFileUrl(url, perms) {
  try {
    const u = new URL(url);
    if (u.hostname) return null; // file://server/share is UNC
    return pathAllowed(fileURLToPath(u), perms.files);
  } catch (e) { return null; }
}

function sanitizeGames(intId, list, perms, max = 2000) {
  const out = [];
  if (!Array.isArray(list)) return out;
  const seen = new Set();
  for (const g of list) {
    if (out.length >= max) break;
    if (!isPlainObject(g) || !isStr(g.id) || g.id.length > 200 || !isStr(g.title) || !isPlainObject(g.launch)) continue;
    const launch = resolveLaunch(g.launch, perms);
    if (!launch) continue;
    const id = intId + ':' + g.id;
    if (seen.has(id)) continue;
    seen.add(id);
    const game = { id, source: intId, title: g.title.slice(0, 300), installed: typeof g.installed === 'boolean' ? g.installed : true, launch };
    if (isPlainObject(g.images)) {
      const images = {};
      for (const k of IMAGE_KEYS) {
        const v = g.images[k];
        const kind = checkImage(v, perms);
        if (kind === 'remote') images[k] = v;
        else if (kind === 'local') {
          images[k] = /^file:/i.test(v) ? localFromFileUrl(v, perms) : pathAllowed(v, perms.files);
        }
      }
      if (Object.keys(images).length) game.images = images;
    }
    if (isPlainObject(g.stats)) game.stats = g.stats;
    out.push(game);
  }
  return out;
}

function makeLimiter(ms) {
  const last = new Map();
  return (key, now = Date.now()) => {
    const prev = last.get(key);
    if (prev !== undefined && now - prev < ms) return false;
    if (last.size > 1000) for (const [k, t] of last) if (now - t >= ms) last.delete(k);
    last.set(key, now);
    return true;
  };
}

module.exports = { expandPath, pathAllowed, registryAllowed, hostAllowed, checkLaunch, checkImage, sanitizeGames, makeLimiter };
