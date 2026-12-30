'use strict';
// Integration host: every enabled integration runs in a dedicated Worker (no DOM) started by its own
// hidden, sandboxed page (integration.html: no Node, own session). The worker can only act through dexco.*,
// relayed by the page to window.dexco (integration-preload.js), whose calls arrive here as 'int:<method>'
// and are checked against the permissions the user approved. The caller is identified
// only from event.sender.id. Network: a webRequest filter on the integration's session lets through its
// own files and https/wss to the declared domains; a dead proxy (with the declared domains bypassed)
// catches what the filter does not see; the page's own CSP (declared hosts only, inherited by the worker)
// refuses the rest, WebTransport included, before any connection. Helpers: hostUtil.js (pure), art.js.
const { BrowserWindow, ipcMain, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const { scanDir, normalizePermissions, newPermissions, samePermissions } = require('./manifest');
const { pathAllowed, registryAllowed, sanitizeGames, makeLimiter } = require('./guard');
const U = require('./hostUtil');
const art = require('./art');

const PAGE = path.join(__dirname, '..', '..', 'integration.html');
const PRELOAD = path.join(__dirname, '..', '..', 'integration-preload.js');
const HANG_MS = 10000; // no answer to pings for this long: error
const LOAD_WATCH_MS = 5000; // uncaught errors this early: error
const LOG_CAP = 200; // console lines logged per run of an integration
const READ_MAX = 20 * 1024 * 1024;
const MAIN_MAX = 5 * 1024 * 1024; // the integration's main file, handed to its page as text
const LIST_MAX = 5000;
const GAMES_GAP_MS = 1000; // games.set applies at most once a second; the latest list wins
const INFLIGHT_MAX = 8; // concurrent API calls per integration
const DEAD_PROXY = '127.0.0.1:9'; // nothing should answer here; see hostUtil.proxyBypass
const REG = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');

let opts = null;
const running = new Map(); // id -> runtime
const byWc = new Map(); // webContents id -> integration id
const everWc = new Set(); // webContents ids that ever belonged to an integration (log filtering)
const configured = new WeakSet(); // sessions with one-time listeners
const notifyLimit = makeLimiter(5000);
const callBucket = U.makeBucket(20, 40); // every int:* call: 20 a second, bursts of 40
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (rt) => running.get(rt.id) === rt && rt.state === 'running';
const changed = () => opts.onChange?.();

function scan() {
  return scanDir('integration', opts.root, opts.appVersion).map((p) => {
    if (p.ok && (opts.reserved || []).includes(p.id)) return { ...p, ok: false, error: 'Id riservato', errorParams: null };
    return p;
  });
}
const conf = (id) => (opts.getSettings().integrations || {})[id] || {};
function saveConf(id, c) { opts.saveSettings({ integrations: { ...(opts.getSettings().integrations || {}), [id]: c } }); }

function log(rt, msg) {
  if (rt.logs > LOG_CAP) return;
  rt.logs++;
  console.log(`[int:${rt.id}] ${rt.logs > LOG_CAP ? '(altri messaggi non registrati)' : String(msg).slice(0, 500)}`);
}

// ---- lifecycle

function setupSession(ses, rt) {
  const filter = { pageFile: PAGE, dir: rt.pkg.dir, network: rt.perms.network };
  ses.webRequest.onBeforeRequest((d, cb) => {
    const ok = U.requestAllowed(d.url, filter);
    if (!ok) log(rt, `richiesta bloccata: ${d.url.slice(0, 200)}`);
    cb({ cancel: !ok });
  });
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  ses.setSpellCheckerEnabled(false); // the dictionary download would be a connection of its own
  if (!configured.has(ses)) {
    configured.add(ses);
    ses.on('will-download', (e) => e.preventDefault()); // never a file on disk
  }
  return ses.setProxy({ mode: 'fixed_servers', proxyRules: DEAD_PROXY, proxyBypassRules: U.proxyBypass(rt.perms.network) });
}

async function start(pkg, perms) {
  stop(pkg.id);
  const rt = { id: pkg.id, pkg, perms, state: 'running', error: null, errorParams: null, games: [], badge: null, logs: 0, inflight: 0, artState: {}, gamesSeq: 0, gamesNext: 0, t0: Date.now(), lastSeen: Date.now() };
  running.set(pkg.id, rt);
  let main = null;
  try { main = pathAllowed(path.join(pkg.dir, pkg.manifest.main), [pkg.dir]); if (main && !fs.statSync(main).isFile()) main = null; } catch { main = null; }
  if (!main) return fail(rt, 'File main mancante');
  rt.main = main;
  const partition = (opts.smoke ? '' : 'persist:') + 'int-' + pkg.id; // smoke: in memory, never the user's data
  rt.ses = session.fromPartition(partition);
  await setupSession(rt.ses, rt);
  if (!alive(rt)) return;
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false,
      backgroundThrottling: false, preload: PRELOAD, partition, additionalArguments: ['--dexco-int=' + pkg.id],
    },
  });
  const wc = win.webContents;
  rt.win = win; rt.wcId = wc.id;
  byWc.set(wc.id, pkg.id); everWc.add(wc.id);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); // WebRTC only through the (dead) proxy
  wc.on('console-message', (e) => {
    const msg = String(e.message || '');
    log(rt, `${e.level === 'info' ? '' : e.level + ': '}${msg}`);
    if (e.level === 'error' && Date.now() - rt.t0 < LOAD_WATCH_MS && /^Uncaught\b/.test(msg)) fail(rt, 'Errore al caricamento: {msg}', { msg: msg.slice(0, 300) });
  });
  wc.on('render-process-gone', (_e, d) => fail(rt, 'Processo terminato ({reason})', { reason: d?.reason || '?' }));
  wc.on('did-fail-load', (_e, code, desc, _url, isMain) => { if (isMain && code !== -3) fail(rt, 'Errore al caricamento: {msg}', { msg: String(desc) }); });
  win.on('unresponsive', () => { clearTimeout(rt.hangTimer); rt.hangTimer = setTimeout(() => fail(rt, 'Non risponde'), HANG_MS); });
  win.on('responsive', () => clearTimeout(rt.hangTimer));
  // Heartbeat: the preload answers pings, so a page stuck in a loop stops answering (hidden pages get no
  // input events, so Chromium's own 'unresponsive' may never fire for them).
  let tick = Date.now();
  rt.watch = setInterval(() => {
    const now = Date.now();
    if (now - tick > 5000) rt.lastSeen = now; // the PC was asleep (or Dexco stuck), not the page
    tick = now;
    if (now - rt.lastSeen > HANG_MS) return fail(rt, 'Non risponde');
    if (!wc.isDestroyed()) wc.send('int:ping');
  }, 1000);
  win.loadURL(`${pathToFileURL(PAGE).href}?net=${encodeURIComponent(U.pageHosts(perms.network))}`).catch(() => { /* did-fail-load handles it */ });
  changed();
}

function teardown(rt, crash) {
  clearInterval(rt.watch); clearTimeout(rt.hangTimer);
  flushStorage(rt);
  if (rt.wcId != null) byWc.delete(rt.wcId);
  const w = rt.win; rt.win = null;
  if (w && !w.isDestroyed()) {
    if (crash) { try { w.webContents.forcefullyCrashRenderer(); } catch { /* already gone */ } }
    w.destroy();
  }
}

// Stopped for good this run: the window goes, its games and panel too. No automatic restart.
function fail(rt, error, params) {
  if (running.get(rt.id) !== rt || rt.state === 'error') return;
  rt.state = 'error'; rt.error = error; rt.errorParams = params || null;
  console.error(`[int:${rt.id}] in errore: ${error}${params ? ' ' + JSON.stringify(params) : ''}`);
  teardown(rt, true);
  const had = rt.games.length;
  rt.games = [];
  if (had) opts.onGamesChanged();
  if (rt.perms.panel) opts.onPanelsChanged();
  changed();
}

function stop(id) {
  const rt = running.get(id);
  if (!rt) return;
  running.delete(id);
  rt.state = 'off';
  teardown(rt, false);
  if (rt.games.length) opts.onGamesChanged();
  if (rt.perms.panel) opts.onPanelsChanged();
  changed();
}

// ---- API (window.dexco), one handler per method; `rt` is the calling integration

function needPerm(ok, name) { if (!ok) throw new Error(`Permesso mancante: ${name}`); }
const denied = (real) => !!(opts.denyRoots && opts.denyRoots.length && pathAllowed(real, opts.denyRoots));

// Final game objects, in one pass: stats copied by value, images as file:// URLs. Remote images not
// downloaded yet are left out and listed in `misses` ({ i: game index, key, url }) for fetchArt.
function finishGames(rt, list, misses) {
  return list.map((g, i) => {
    const out = { id: g.id, source: g.source, title: g.title, installed: g.installed, launch: g.launch, images: {} };
    const stats = U.cleanStats(g.stats);
    if (stats) out.stats = stats;
    for (const [key, v] of Object.entries(g.images || {})) {
      const queue = new Set();
      const u = art.resolve(opts.dataRoot, rt.id, v, rt.perms, queue, rt.artState);
      if (u) out.images[key] = u; else if (queue.size) misses.push({ i, key, url: v });
    }
    return out;
  });
}

// Downloads the missing images (4 at a time), then patches only the games that got one.
async function fetchArt(rt, misses, seq) {
  const urls = [...new Set(misses.map((m) => m.url))];
  const got = new Map();
  let i = 0;
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (i < urls.length && alive(rt) && rt.gamesSeq === seq) {
      const url = urls[i++];
      const href = await art.download(rt.ses, opts.dataRoot, rt.id, url, rt.perms.network, rt.artState);
      if (href) got.set(url, href);
    }
  }));
  if (!got.size || !alive(rt) || rt.gamesSeq !== seq) return;
  const next = rt.games.slice();
  for (const m of misses) {
    const href = got.get(m.url);
    if (!href) continue;
    if (next[m.i] === rt.games[m.i]) next[m.i] = { ...next[m.i], images: { ...next[m.i].images } };
    next[m.i].images[m.key] = href;
  }
  rt.games = next;
  opts.onGamesChanged();
}

function storageFile(rt) { return path.join(opts.dataRoot, rt.id + '.json'); }
function storage(rt) {
  if (!rt.store) {
    let data = null;
    try { data = JSON.parse(fs.readFileSync(storageFile(rt), 'utf8')); } catch { /* none yet */ }
    rt.store = U.makeStore(data);
  }
  return rt.store;
}
function flushStorage(rt) {
  if (!rt.storeDirty) return;
  clearTimeout(rt.storeTimer);
  rt.storeDirty = false;
  try { const f = storageFile(rt); fs.writeFileSync(f + '.tmp', rt.store.json()); fs.renameSync(f + '.tmp', f); } catch (e) { console.error(`[int:${rt.id}] storage:`, e.message); }
}

const API = {
  // The main file's text, for the page's bootstrap (it starts the worker with it). Not part of dexco.*.
  async source(rt) {
    const st = await fs.promises.stat(rt.main);
    if (st.size > MAIN_MAX) throw new Error('File troppo grande');
    const buf = await fs.promises.readFile(rt.main);
    if (buf.length > MAIN_MAX) throw new Error('File troppo grande');
    return buf.toString('utf8');
  },
  async notify(rt, n) {
    needPerm(rt.perms.notify, 'notify');
    const c = U.cleanNotify(n, rt.pkg.name);
    if (!c) throw new Error('Notifica non valida');
    if (!notifyLimit(rt.id)) return false; // dropped, not queued
    let icon = c.icon ? art.resolve(opts.dataRoot, rt.id, c.icon, rt.perms, null, rt.artState) : null;
    if (!icon && c.icon && /^https:/i.test(c.icon)) icon = await art.download(rt.ses, opts.dataRoot, rt.id, c.icon, rt.perms.network, rt.artState);
    if (!alive(rt)) return false;
    opts.notify.push({ kind: 'integration', title: c.title, text: c.text, where: c.where, icon: icon || undefined });
    return true;
  },
  async 'games.set'(rt, list) {
    needPerm(rt.perms.games, 'games');
    if (!Array.isArray(list)) throw new Error('Elenco non valido');
    const seq = ++rt.gamesSeq;
    const gap = rt.gamesNext - Date.now();
    if (gap > 0) await wait(gap);
    if (!alive(rt) || rt.gamesSeq !== seq) return null; // a newer list came in meanwhile
    rt.gamesNext = Date.now() + GAMES_GAP_MS;
    const before = Array.isArray(list) ? list.length : 0;
    const src = sanitizeGames(rt.id, list, rt.perms).filter((g) => g.launch.type !== 'exe' || (!denied(g.launch.target) && !(g.launch.cwd && denied(g.launch.cwd))));
    if (src.length < before) log(rt, `games.set: ${before - src.length} giochi scartati`);
    const misses = [];
    rt.games = finishGames(rt, src, misses);
    opts.onGamesChanged();
    if (misses.length) fetchArt(rt, misses, seq).catch((e) => log(rt, `immagini: ${e.message}`));
    return rt.games.length;
  },
  async 'files.read'(rt, p, enc) {
    needPerm(rt.perms.files.length, 'files');
    if (enc !== undefined && enc !== null && enc !== 'utf8' && enc !== 'base64') throw new Error('Codifica non valida');
    const real = pathAllowed(p, rt.perms.files);
    if (!real || denied(real)) throw new Error('Percorso non consentito');
    const st = await fs.promises.stat(real);
    if (!st.isFile()) throw new Error('Non è un file');
    if (st.size > READ_MAX) throw new Error('File troppo grande');
    const buf = await fs.promises.readFile(real);
    if (buf.length > READ_MAX) throw new Error('File troppo grande');
    return buf.toString(enc || 'utf8');
  },
  async 'files.list'(rt, dir) {
    needPerm(rt.perms.files.length, 'files');
    const real = pathAllowed(dir, rt.perms.files);
    if (!real || denied(real)) throw new Error('Percorso non consentito');
    const items = await fs.promises.readdir(real, { withFileTypes: true });
    return items.slice(0, LIST_MAX).map((d) => ({ name: d.name, dir: d.isDirectory() }));
  },
  async 'registry.read'(rt, key, value) {
    needPerm(rt.perms.registry.length, 'registry');
    if (!U.regKeyOk(key) || !U.regValueOk(value) || !registryAllowed(key, rt.perms.registry)) throw new Error('Chiave non consentita');
    const args = ['query', key];
    if (value === '') args.push('/ve'); else if (typeof value === 'string') args.push('/v', value);
    const out = await new Promise((r) => execFile(REG, args, { encoding: 'utf8', windowsHide: true, timeout: 3000, maxBuffer: 1024 * 1024 }, (err, o) => r(err ? '' : o)));
    const vals = U.parseRegValues(out);
    if (typeof value === 'string') { const v = Object.values(vals)[0]; return v === undefined ? null : v; }
    return vals;
  },
  async 'panel.badge'(rt, n) {
    needPerm(rt.perms.panel, 'panel');
    const v = Math.max(0, Math.min(9999, Math.floor(Number(n)) || 0));
    if (v !== rt.badge) { rt.badge = v; opts.onPanelsChanged(); }
    return v;
  },
  async 'storage.get'(rt, key) { return storage(rt).get(key); },
  async 'storage.set'(rt, key, value) {
    storage(rt).set(key, value);
    rt.storeDirty = true;
    clearTimeout(rt.storeTimer);
    rt.storeTimer = setTimeout(() => flushStorage(rt), 500);
    return true;
  },
};

function setupIpc() {
  const caller = (e) => {
    const id = byWc.get(e.sender.id);
    const rt = id && running.get(id);
    return rt && rt.wcId === e.sender.id && rt.state === 'running' ? rt : null;
  };
  // Answers are { ok, value } or { ok: false, error }: a thrown error would make Electron print a stack
  // for every refused call, and an integration could fill the log with them.
  const run = async (name, fn, e, args) => {
    const rt = caller(e);
    if (!rt) throw new Error('Integrazione non attiva');
    rt.lastSeen = Date.now();
    if (!callBucket(rt.id)) throw new Error('rate'); // before any other work
    if (args.length > 3) throw new Error('Argomenti non validi');
    if (name === 'games.set' && Array.isArray(args[0]) && args[0].length > U.MAX_GAMES_IN) throw new Error('Troppi giochi');
    if (args.some((a) => U.sizeOver(a))) throw new Error('Dati troppo grandi');
    if (rt.inflight >= INFLIGHT_MAX) throw new Error('Troppe richieste');
    rt.inflight++;
    try { return await fn(rt, ...args); } finally { rt.inflight--; }
  };
  for (const [name, fn] of Object.entries(API)) {
    ipcMain.handle('int:' + name, (e, ...args) => run(name, fn, e, args).then(
      (value) => ({ ok: true, value }),
      (err) => ({ ok: false, error: String(err?.code ? `Errore di sistema (${err.code})` : err?.message || err).slice(0, 300) }),
    ));
  }
  ipcMain.on('int:pong', (e) => { const rt = caller(e); if (rt) rt.lastSeen = Date.now(); });
}

// ---- public

// o: { root, dataRoot, appVersion, getSettings, saveSettings, notify, onGamesChanged, onPanelsChanged,
//      onChange?, reserved?: string[] (ids taken by built-in sources), denyRoots?: string[], smoke? }
function init(o) {
  opts = { onGamesChanged() {}, onPanelsChanged() {}, ...o };
  setupIpc();
  // Enabled at the last run and nothing new asked since: start. New permissions: wait for approval.
  for (const pkg of scan()) {
    const c = conf(pkg.id);
    if (!pkg.ok || !c.enabled || newPermissions(c.approved || null, pkg.manifest.permissions)) continue;
    start(pkg, normalizePermissions(pkg.manifest.permissions)).catch((e) => console.error(`[int:${pkg.id}] avvio:`, e.message));
  }
}

function list() {
  return scan().map((pkg) => {
    const c = conf(pkg.id);
    const requested = normalizePermissions(pkg.manifest.permissions);
    const pending = pkg.ok ? newPermissions(c.approved || null, pkg.manifest.permissions) : null;
    const rt = running.get(pkg.id);
    let state = 'off';
    if (rt) state = rt.state;
    else if (c.enabled && pkg.ok && pending) state = 'needs-approval';
    const item = { ...pkg, enabled: !!c.enabled, state, pending, requested };
    if (rt && rt.state === 'error') { item.error = rt.error; item.errorParams = rt.errorParams; }
    return item;
  });
}

// Approves what the manifest asks for now and starts it. With `shown` (the set the user saw in the
// consent dialog), refuses if the manifest asks for anything else by now.
async function enable(id, { shown } = {}) {
  const pkg = scan().find((p) => p.id === id);
  if (!pkg || !pkg.ok) throw new Error('Integrazione non valida');
  const perms = normalizePermissions(pkg.manifest.permissions);
  if (shown !== undefined && !samePermissions(shown, perms)) throw new Error('Permessi cambiati, riprova');
  saveConf(id, { enabled: true, approved: perms });
  await start(pkg, perms);
}

function disable(id) {
  stop(id);
  saveConf(id, { ...conf(id), enabled: false });
  changed();
}

const games = () => [...running.values()].filter((rt) => rt.state === 'running').flatMap((rt) => rt.games);

const panels = () => [...running.values()]
  .filter((rt) => rt.state === 'running' && rt.perms.panel)
  .map((rt) => ({ id: rt.id, title: rt.perms.panel.title || rt.pkg.name, url: rt.perms.panel.url, dir: rt.pkg.dir, badge: rt.badge })); // badge: null until panel.badge is called

function gameEvent({ id, title, state }) {
  if (state !== 'start' && state !== 'stop') return;
  const d = { id: String(id), title: String(title || ''), state };
  for (const rt of running.values()) if (alive(rt) && rt.win && !rt.win.isDestroyed()) rt.win.webContents.send('int:game', d);
}

function stopAll() { for (const id of [...running.keys()]) stop(id); }
const isIntegration = (wc) => !!wc && everWc.has(wc.id);

module.exports = { init, list, enable, disable, games, panels, gameEvent, stopAll, isIntegration };
