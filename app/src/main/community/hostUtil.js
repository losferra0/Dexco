'use strict';
// Pure helpers for the integration host (host.js): request filter decisions, payload caps, stats and
// notification cleaning, registry output parsing, private storage. Node only, no Electron.
const path = require('path');
const { fileURLToPath } = require('url');
const { pathAllowed, hostAllowed } = require('./guard');

const MAX_ARG_BYTES = 2 * 1024 * 1024; // any single IPC argument (approximate JSON size)
const MAX_GAMES_IN = 5000; // games.set lists longer than this are refused before any work
const STORAGE_MAX = 1024 * 1024; // whole storage file, JSON

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// True when the JSON size of `v` is over `limit` bytes (approximate: UTF-16 length). Cost is bounded by
// the limit, not by the value: array lengths are counted before their items are looked at (a sparse array
// of length 3e7 is 13 bytes over IPC), binary data counts 8 bytes per byte (its JSON form), and keys are walked one by one
// with an early stop. Cycles, Maps, Sets and odd types count as over.
function sizeOver(v, limit = MAX_ARG_BYTES) {
  let total = 0;
  const seen = new Set();
  const stack = [v];
  while (stack.length) {
    const x = stack.pop();
    if (x === null || x === undefined || typeof x === 'boolean') total += 5;
    else if (typeof x === 'number') total += 24;
    else if (typeof x === 'string') total += x.length + 2;
    else if (typeof x === 'object') {
      if (seen.has(x)) return true;
      seen.add(x);
      if (ArrayBuffer.isView(x) || x instanceof ArrayBuffer) total += x.byteLength * 8 + 2; // as JSON each byte is "k":n,
      else if (Array.isArray(x)) {
        total += 2 + x.length;
        if (total > limit) return true;
        for (let i = 0; i < x.length; i++) stack.push(x[i]);
      } else if (x instanceof Map || x instanceof Set) return true;
      else {
        total += 2;
        for (const k in x) {
          if (!Object.prototype.hasOwnProperty.call(x, k)) continue;
          total += k.length + 4;
          if (total > limit) return true;
          stack.push(x[k]);
        }
      }
    } else return true; // functions, symbols, bigint: not plain data
    if (total > limit) return true;
  }
  return false;
}

// Token bucket: `rate` calls a second, up to `burst` at once. take(key) -> false when over.
function makeBucket(rate, burst) {
  const b = new Map();
  return (key, now = Date.now()) => {
    let e = b.get(key);
    if (!e) { e = { tokens: burst, t: now }; b.set(key, e); }
    e.tokens = Math.min(burst, e.tokens + ((now - e.t) / 1000) * rate);
    e.t = now;
    if (e.tokens < 1) return false;
    e.tokens -= 1;
    return true;
  };
}

// Webrequest filter decision for an integration's session. Allowed: the host page itself, files inside
// the integration's folder (after resolving links), https/wss to the declared domains. Everything else no.
function requestAllowed(url, { pageFile, dir, network }) {
  let u;
  try { u = new URL(url); } catch (e) { return false; }
  if (u.protocol === 'file:') {
    if (u.hostname) return false; // file://server/share is UNC
    let p;
    try { p = fileURLToPath(u); } catch (e) { return false; }
    if (pageFile && path.win32.normalize(p).toLowerCase() === path.win32.normalize(pageFile).toLowerCase()) return true;
    return !!dir && pathAllowed(p, [dir]) !== null;
  }
  if (u.protocol === 'https:') return hostAllowed(url, network);
  if (u.protocol === 'wss:') return hostAllowed('https:' + url.slice(4), network);
  return false;
}

// Proxy bypass list for an integration's session: only the declared domains go direct; everything else
// (loopback included) goes to a dead proxy. This backs the webRequest filter for connections it does not
// see (WebRTC relays, preconnects).
function proxyBypass(domains) {
  const out = ['<-loopback>'];
  for (const d of domains || []) {
    if (typeof d !== 'string') continue;
    const dom = d.toLowerCase().replace(/^\.+|\.+$/g, '');
    if (!/^[a-z0-9.-]+$/.test(dom)) continue;
    out.push(dom, '*.' + dom);
  }
  return out.join(',');
}

// Declared domains for the integration page's own CSP (?net=), comma separated; odd entries are left out
// (the page checks them again).
function pageHosts(domains) {
  const out = [];
  for (const d of domains || []) {
    if (typeof d !== 'string') continue;
    const dom = d.toLowerCase().replace(/^\.+|\.+$/g, '');
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(dom) && !out.includes(dom)) out.push(dom);
  }
  return out.join(',');
}

// Only the stats fields the UI knows, copied by value; never the object an integration passed.
function cleanStats(s) {
  if (!isPlainObject(s)) return undefined;
  const out = {};
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const n = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  const pt = own(s, 'playtimeMinutes'), lp = own(s, 'lastPlayed'), a = own(s, 'achievements');
  if (n(pt)) out.playtimeMinutes = Math.round(pt);
  if (typeof lp === 'string' && lp.length <= 40 && !Number.isNaN(Date.parse(lp))) out.lastPlayed = lp;
  if (isPlainObject(a) && n(own(a, 'unlocked')) && n(own(a, 'total')) && a.unlocked <= a.total) {
    out.achievements = { unlocked: Math.floor(a.unlocked), total: Math.floor(a.total) };
  }
  return Object.keys(out).length ? out : undefined;
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\0-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, max) : '');

// Notification from an integration: title required, text optional; `where` shows the integration's own
// name so a card can't pass for Dexco, Discord or another integration. The icon is resolved by the caller.
function cleanNotify(n, name) {
  if (!isPlainObject(n)) return null;
  const title = str(n.title, 120);
  if (!title) return null;
  const where = str(n.where, 60);
  return { title, text: str(n.text, 300), where: where ? `${where} · ${name}` : name, icon: typeof n.icon === 'string' ? n.icon : null };
}

// `reg query <key> [/v name | /ve]` output -> { valueName: data }. Data is the text reg prints.
function parseRegValues(out) {
  const res = {};
  let inKey = false;
  for (const line of String(out).split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) { if (inKey) break; inKey = true; continue; } // first key only, no subkeys
    const m = /^\s{4}(.*?)\s{4}(REG_\w+)(?:\s{4}(.*))?$/.exec(line);
    if (m && inKey) res[m[1]] = m[3] ?? '';
  }
  return res;
}

// Registry keys must start with a short hive name (HKLM, HKCU, HKCR, HKU, HKCC). Long names
// (HKEY_LOCAL_MACHINE\...) are refused here, and registryAllowed already fails closed on them because
// declared prefixes are compared as written. Authors must use the short form in `permissions.registry`.
const HIVE_RE = /^(HKLM|HKCU|HKCR|HKU|HKCC)\\[^\0-\x1f]+$/i;
function regKeyOk(key) { return typeof key === 'string' && key.length <= 400 && HIVE_RE.test(key) && !/\\\\/.test(key); }
// Value names that reg.exe could read as a switch are refused.
function regValueOk(v) { return v === undefined || v === null || (typeof v === 'string' && v.length <= 200 && !/^[/-]/.test(v) && !/[\0-\x1f]/.test(v)); }

// Private storage of one integration, kept in memory with the JSON size of each entry, so a set costs
// the size of its value, not of the whole store. set() throws when the key is bad or the store would pass max.
function makeStore(initial, max = STORAGE_MAX) {
  const data = Object.create(null);
  const sizes = new Map();
  let total = 2;
  const entry = (k, json) => JSON.stringify(k).length + json.length + 2;
  if (initial && typeof initial === 'object' && !Array.isArray(initial)) {
    for (const k of Object.keys(initial)) {
      const json = JSON.stringify(initial[k]);
      if (json === undefined) continue;
      data[k] = initial[k]; sizes.set(k, entry(k, json)); total += sizes.get(k);
    }
  }
  return {
    get(key) { return typeof key === 'string' && sizes.has(key) ? data[key] : null; },
    set(key, value) {
      if (typeof key !== 'string' || !key || key.length > 200) throw new Error('Chiave non valida');
      const old = sizes.get(key) || 0;
      if (value === undefined || value === null) { if (old) { delete data[key]; sizes.delete(key); total -= old; } return; }
      if (sizeOver(value, max)) throw new Error('Archivio pieno');
      const json = JSON.stringify(value);
      const size = entry(key, json);
      if (total - old + size > max) throw new Error('Archivio pieno');
      data[key] = JSON.parse(json); sizes.set(key, size); total += size - old;
    },
    size: () => total,
    json: () => JSON.stringify(data),
  };
}

module.exports = {
  MAX_ARG_BYTES, MAX_GAMES_IN, STORAGE_MAX,
  sizeOver, makeBucket, requestAllowed, proxyBypass, pageHosts, cleanStats, cleanNotify, parseRegValues, regKeyOk, regValueOk, makeStore,
};
