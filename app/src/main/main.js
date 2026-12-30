const { app, BrowserWindow, ipcMain, shell, globalShortcut, dialog, net, Tray, Menu, nativeImage, powerMonitor } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const libraries = require('./libraries');
const { palette } = require('./palette');
const artwork = require('./artwork');
const { detector, killGame, setMuted, unmuteAtQuit, focusGame, gameWindow, followWindow, takeFront, isForeground, hasWindow, getVolume, setVolume, focusWindow, showDesktop, freezeGame, hasAntiCheat, pressKey, HELPER } = require('./running');
const notify = require('./notify');
const stream = require('./stream');
const updater = require('./updater');
const { t, setLang } = require('../renderer/i18n.js');
const features = require('./features');
const mediaFiles = require('./media');
const extensions = require('./extensions');
const overlay = require('./overlay');
const { lockWindow } = require('./lockWindow');
const gamepad = require('./gamepad');
const display = require('./display');
const { scanDir, readPackage, describePermissions } = require('./community/manifest');
const communityThemes = require('./community/themes');
const localApi = require('./community/localApi');
const integrations = require('./community/host');
const panels = require('./community/panels');
const { pathToFileURL } = require('url');
const crypto = require('crypto');

const OVERLAY_KEY = 'Alt+Shift+G'; // keyboard shortcut for the in-game overlay
const COMMUNITY_GUIDE = 'https://github.com/losferra0/Dexco/blob/main/docs/community.md';
const LOCAL_API_PORT = 47801; // localApi.js default

const SMOKE = process.argv.includes('--smoke');
// Data folder kept from before the rename to Dexco (games cache, settings, Epic login).
if (!process.argv.some((x) => x.startsWith('--user-data-dir'))) app.setPath('userData', path.join(app.getPath('appData'), 'gamelauncher'));
const DEFAULT_SETTINGS = {
  lang: 'en', autostart: true, fullscreen: false, refreshMinutes: 10,
  // look: theme 'game' (colors of the focused game) or 'fixed' (one of THEMES)
  // 'community': the theme chosen in communityTheme (a folder in themes\<id>)
  theme: 'game', accent: 'graphite', communityTheme: null, homeBg: true, motion: 'full', uiScale: 100,
  // library
  homeCount: 5, sort: 'az', showAll: false, hiddenStores: [], favorites: [],
  // in game
  notifyAch: true, remindFirst: 120, remindEvery: 60, muteAway: true, freezeAway: true,
  // official features installed from the Marketplace: { [id]: true }
  // (no default: a settings file without it comes from before the Marketplace, see features.inherited)
  // clips (feature 'clips'): length, key, and which tracks are recorded besides the game's
  clipSeconds: 30, clipKey: 'Alt+F8', clipShare: true, clipDiscord: true, clipMic: true,
  medalClipKey: 'F8', medalShotKey: '', // feature 'medal': the keys set in Medal
  // more
  // community: opt-in local notification endpoint (127.0.0.1) and its bearer token (made on first enable)
  localApi: false, localApiToken: '',
  // community integrations: { [id]: { enabled, approved: <permissions approved by the user> } }
  integrations: {},
  cardSize: 'm', clock: '24', intro: true, saverMinutes: 10, swapAB: false, stick: 'mid', notifyPos: 'tr', notifySeconds: 6,
};
// Fixed themes (Settings > Aspetto): accent + background.
const THEMES = {
  graphite: { label: 'Grafite', accent: '#c9ced8', bg: '#0e0f12' },
  violet: { label: 'Viola', accent: '#a78bfa', bg: '#110d1c' },
  blue: { label: 'Blu', accent: '#60a5fa', bg: '#0a111f' },
  teal: { label: 'Acqua', accent: '#2dd4bf', bg: '#081514' },
  green: { label: 'Verde', accent: '#4ade80', bg: '#0a140e' },
  amber: { label: 'Ambra', accent: '#fbbf24', bg: '#171108' },
  orange: { label: 'Arancio', accent: '#fb923c', bg: '#180e08' },
  red: { label: 'Rosso', accent: '#f87171', bg: '#190b0b' },
  pink: { label: 'Rosa', accent: '#f472b6', bg: '#190b14' },
};
const file = (name) => path.join(app.getPath('userData'), name);

// Community packages live under one root. Smoke runs use a throw-away folder, never the user's data.
let smokeRoot = null;
function communityDir(sub) {
  if (SMOKE) smokeRoot = smokeRoot || fs.mkdtempSync(path.join(require('os').tmpdir(), 'dexco-smoke-'));
  const dir = path.join(SMOKE ? smokeRoot : app.getPath('userData'), sub);
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* read-only disk: scans just find nothing */ }
  return dir;
}
// The official themes installed from the Marketplace, then the folders in themes\<id> (an official id wins).
function listThemes() {
  const own = features.list().filter((f) => f.theme && f.installed).map((f) => ({ ...readPackage('theme', path.join(communityDir('extensions'), f.id)), official: true }));
  return [...own, ...scanDir('theme', communityDir('themes'), app.getVersion()).filter((p) => !own.some((o) => o.id === p.id))];
}
const activeTheme = () => (settings.theme === 'community' && settings.communityTheme ? listThemes().find((p) => p.id === settings.communityTheme && p.ok) || null : null);

// Colors for the overlay and notifications: the fixed theme (built-in or community), or the game's.
const gameColors = async (art) => {
  if (settings.theme === 'community') {
    const c = communityThemes.fixedColors(activeTheme());
    if (c) return c;
  } else if (settings.theme === 'fixed') return THEMES[settings.accent] || THEMES.graphite;
  return art ? palette(art).catch(() => null) : null;
};

// Diagnostics: what main logs also goes to userData/launcher.log (started over past 1 MB),
// so a game session that misbehaves can be looked at afterwards.
(function logToFile() {
  const out = file('launcher.log');
  try { if (fs.statSync(out).size > 1e6) fs.unlinkSync(out); } catch { /* no log yet */ }
  for (const k of ['log', 'error']) {
    const orig = console[k].bind(console);
    console[k] = (...a) => {
      orig(...a);
      try { fs.appendFileSync(out, `${new Date().toISOString()} ${k === 'error' ? 'ERR ' : ''}${a.map((x) => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`); } catch { /* disk full / locked */ }
    };
  }
})();
function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
}
// Local notification endpoint: started and stopped by the localApi setting. Never in smoke mode.
let localApiServer = null;
let localApiError = null;
let localApiBusy = Promise.resolve();
function syncLocalApi() {
  localApiBusy = localApiBusy.then(async () => {
    try {
      if (localApiServer && !settings.localApi) { await localApiServer.stop(); localApiServer = null; }
      localApiError = null;
      if (SMOKE || !settings.localApi || localApiServer) return;
      if (!settings.localApiToken) {
        settings = { ...settings, localApiToken: crypto.randomBytes(16).toString('hex') };
        writeJson('settings.json', settings);
      }
      localApiServer = await localApi.start({
        token: settings.localApiToken,
        // `source` is chosen by the caller: show it next to the fixed label so it can't pass for Dexco.
        onNotify: ({ title, text, source }) => notify.push({ kind: 'integration', title, text, where: source ? `${source} · ${t('Notifica locale')}` : t('Notifica locale') }),
      });
    } catch (e) { localApiError = e.message; console.error('[localApi] cannot start:', e.message); }
  }).catch((e) => console.error('[localApi]', e));
  return localApiBusy;
}

function writeJson(name, data) {
  // Smoke runs never write the user's data (settings, games, artwork, stats): everything stays in memory.
  if (SMOKE) return;
  const target = file(name);
  fs.writeFileSync(target + '.tmp', JSON.stringify(data, null, 2));
  fs.renameSync(target + '.tmp', target); // atomic-ish: never leave a half-written cache
}
// For what must go on when the file can't be written (disk full, held by an antivirus): it is written again later.
function cacheJson(name, data) { try { writeJson(name, data); } catch (e) { console.error('[write]', name, e.message); } }

let win = null;
let settings = DEFAULT_SETTINGS;
const notifyStyle = () => notify.style({ pos: settings.notifyPos, ms: settings.notifySeconds * 1000 });
let games = [];
let merged = null; // the last rebuild's games, without our own stats
let ownStats = {}; // { [gameId]: { playtimeMinutes, lastPlayed } } tracked by this launcher
let refreshing = null;

// Library stats win; our own tracking fills the gaps.
function withOwnStats(list) {
  return list.map((g) => {
    const own = ownStats[g.id];
    if (!own) return g;
    const s = g.stats || {};
    return {
      ...g,
      stats: {
        ...s,
        playtimeMinutes: s.playtimeMinutes ?? own.playtimeMinutes,
        lastPlayed: [s.lastPlayed, own.lastPlayed].filter(Boolean).sort().pop(),
      },
    };
  });
}

// Built-in libraries first, then the games of running integrations: on equal ids the built-in one wins.
// Only built-in games get Steam artwork; an integration's art comes from the integration alone.
let scanned = null; // last result of libraries.scanAll()
let filled = null; // `scanned` + manual games, with artwork filled in
async function rebuildOnce() {
  if (!filled) {
    const art = readJson('artwork.json', {});
    const base = scanned, own = manual;
    filled = await artwork.fill([...(base || []), ...own.map(manualGame)], art);
    if (scanned !== base || manual !== own) filled = null; // changed meanwhile: the next rebuild fills it
    cacheJson('artwork.json', art);
  }
  const byId = new Map();
  // Read the integration games now, as they are applied: a failed integration's games never come back.
  for (const g of [...(filled || scanned || []), ...integrations.games()]) if (!byId.has(g.id)) byId.set(g.id, g);
  merged = [...byId.values()].sort((a, b) => a.title.localeCompare(b.title));
  games = withOwnStats(merged);
  cacheJson('games.json', games);
  win?.webContents.send('games:updated', games);
  return games;
}
// At most one rebuild running and one waiting; callers while one waits share it.
let rebuildRun = null, rebuildNext = null;
function rebuild() {
  if (!rebuildRun) {
    rebuildRun = rebuildOnce().finally(() => { rebuildRun = null; });
    return rebuildRun;
  }
  const next = () => { rebuildNext = null; return rebuild(); };
  rebuildNext ??= rebuildRun.then(next, next);
  return rebuildNext;
}
function refresh() {
  refreshing ??= libraries.scanAll().then((list) => { scanned = list; filled = null; return rebuild(); }).finally(() => { refreshing = null; });
  return refreshing;
}
// An integration changed its games: merge again without rescanning the libraries (debounced).
let rebuildTimer = null;
function integrationGamesChanged() {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => { (scanned ? rebuild() : refresh()).catch((e) => console.error('[int] games', e)); }, 300);
}

// Games added by hand (Settings > Libreria): manual.json = [{ id, title, exe, args? }] (args as typed).
let manual = [];
let pickedExe = null; // last exe chosen in the file dialog: the only one manual:add accepts
// "a b" and --x="a b" stay one argument each.
const splitArgs = (s) => (String(s || '').match(/(?:"[^"]*"|[^\s"])+/g) || []).map((a) => a.replace(/"/g, ''));
// No tracking for Windows' own programs (cmd, powershell...): "Close game" stops everything running from installDir.
const inWindows = (exe) => path.resolve(exe).toLowerCase().startsWith((process.env.SystemRoot || 'C:\\Windows').toLowerCase() + path.sep);
// In a folder shared with other programs only the exe itself is the game: "Close game" must not stop the others.
const SHARED = () => [...['desktop', 'downloads', 'documents', 'home'].map((n) => { try { return app.getPath(n); } catch { return null; } }), process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map((d) => path.resolve(d).toLowerCase());
function ownFolder(exe) {
  const dir = path.dirname(path.resolve(exe));
  return dir === path.parse(dir).root || SHARED().includes(dir.toLowerCase()) ? exe : dir;
}
const manualGame = (m) => ({
  id: m.id, source: 'manual', title: m.title, installed: true, installDir: inWindows(m.exe) ? undefined : ownFolder(m.exe),
  launch: { type: 'exe', target: m.exe, args: splitArgs(m.args) },
});
function setManual(list) {
  manual = list;
  writeJson('manual.json', manual);
  filled = null;
  return scanned ? rebuild() : refresh();
}
async function manualPick() {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: t('Programmi'), extensions: ['exe'] }] });
  pickedExe = r.canceled ? null : r.filePaths[0];
  return pickedExe && { exe: pickedExe, title: path.basename(pickedExe, path.extname(pickedExe)) };
}
function manualAdd(title, args) {
  const exe = pickedExe;
  title = String(title || '').trim().slice(0, 200);
  args = String(args || '').trim();
  if (!exe || !title) return false;
  pickedExe = null;
  // Same exe, other arguments: another game (emulators). Without arguments the id is the one 0.3.0 gave.
  const id = 'manual:' + crypto.createHash('sha1').update(exe.toLowerCase() + (args && '\n' + args)).digest('hex').slice(0, 12);
  return setManual([...manual.filter((m) => m.id !== id), { id, title, exe, args }]).then(() => true);
}

function applyAutostart() {
  // Only the packaged exe: in dev, process.execPath is the bare electron.exe.
  // Portable build runs from a temp extraction dir; register the outer exe instead.
  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: !!settings.autostart,
      path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
    });
  }
}

function recordPlay(id, minutes = 0) {
  const s = (ownStats[id] ??= { playtimeMinutes: 0 });
  s.playtimeMinutes += minutes;
  s.lastPlayed = new Date().toISOString();
  cacheJson('stats.json', ownStats);
  games = withOwnStats(merged || games);
  win?.webContents.send('games:updated', games);
}

// Game session: wait for the game to show up (launching screen), then until it closes (black screen),
// then bring the launcher back on the game's page. States are sent to the renderer as 'game:state':
// running | away (launcher in front, game muted) | exited (back to its page) | closed (ended while away) | failed.
let session = null; // { game, started, away }
const START_TIMEOUT = 3 * 60000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sendState = (id, state) => win?.webContents.send('game:state', { id, state });

// While the game starts the launcher stays above everything (Steam's "launching" window included),
// so starting a game feels like one app; once the game is up it can take the screen.
function keepOnTop(on) {
  if (!win) return;
  win.setAlwaysOnTop(on, 'screen-saver');
  if (on) { if (win.isMinimized()) win.restore(); win.show(); win.moveTop(); }
}
function endSession(token) {
  if (session !== token) return;
  session = null;
  keepOnTop(false);
  overlay.hide();
  if (token) syncPause(token); // whatever ended it, nothing of the game stays paused
}

// Windows remembers the mute for each program: a game that closed by itself while muted would start silent.
// shortcut: forgotten when Dexco closes, save it to disk if someone meets that.
const leftMuted = new Set(); // game ids
function unmute(s) { if (s.muted) setMuted(s.game, false); s.muted = false; }
async function unmuteAgain(s) {
  if (!leftMuted.delete(s.game.id)) return;
  for (let i = 0; i < 20 && session === s && !s.away; i++) { if (Number(await setMuted(s.game, false))) return; await wait(3000); } // until it plays something
}

async function watch(game, token) {
  const isRunning = detector(game);
  const alive = () => session === token;
  const t0 = Date.now();
  console.log(`[game] avvio ${game.title} (${game.id}) dir=${game.installDir || '-'}`);
  keepOnTop(true);
  // "Started" means the game shows its real window: its own launcher, splash and anti-cheat pop-ups
  // (Steam, Rockstar, BattlEye...) open first and stay under the launching screen.
  // A game that runs but never shows a big window (small splash, unusual setups) counts as started after 20 s.
  for (let seen = 0; ;) {
    if (!alive()) return;
    if (await isRunning()) {
      if (!seen) console.log(`[game] processo rilevato dopo ${Math.round((Date.now() - t0) / 1000)} s, attendo la finestra`);
      seen ||= Date.now();
      if (!game.installDir || Date.now() - seen > 20000 || (await hasWindow(game))) break;
    } else if (Date.now() - t0 > START_TIMEOUT) { console.log('[game] nessun processo del gioco trovato'); endSession(token); return sendState(game.id, 'failed'); }
    if (win) { win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); } // pop-ups that open topmost go above us: take the top again
    await wait(1000);
  }
  if (!alive()) return;
  console.log(`[game] in gioco dopo ${Math.round((Date.now() - t0) / 1000)} s`);
  const started = Date.now();
  token.started = started;
  token.antiCheat = game.installDir ? hasAntiCheat(game).catch(() => true) : Promise.resolve(true); // looked up once, used by syncPause
  keepOnTop(false);
  sendState(game.id, 'running');
  tellFeatures();
  toGame(game, token).catch((e) => console.error('focus failed', e)); // it opened under the launching screen
  unmuteAgain(token);
  companion(token).catch((e) => console.error('companion failed', e));
  // Two misses in a row: a game restarting itself (launcher -> game exe) is not a close.
  for (let misses = 0; alive() && misses < 2;) { await wait(3000); misses = (await isRunning()) ? 0 : misses + 1; }
  if (alive()) finish(token);
}

// While a game runs: our own achievement pop-ups (store data polled: Steam every 15 s, Epic every minute).
async function companion(token) {
  const g = token.game;
  const since = token.started - 5 * 60000; // read now: `woke` moves it
  const art = g.images?.hero || g.images?.cover;
  const base = { art, palette: await gameColors(art) };
  const unlocked = async () => ((await libraries.details(g.id))?.achievements || []).filter((a) => a.unlocked);
  const known = new Set((await unlocked()).map((a) => a.name));
  console.log(`[ach] ${g.title}: ${known.size} obiettivi già sbloccati, controllo ogni ${(g.source === 'epic' ? 60000 : 15000) / 1000} s`);
  const every = g.source === 'epic' ? 60000 : 15000;
  let lastCheck = Date.now();
  while (session === token) {
    await wait(5000);
    if (session !== token) return;
    if (settings.notifyAch && Date.now() - lastCheck >= every) {
      lastCheck = Date.now();
      for (const a of await unlocked()) {
        if (known.has(a.name)) continue;
        known.add(a.name);
        // Unlocked in the past: the first list could not be read, or the store has only now copied it to this PC.
        if (Date.parse(a.unlockedAt) < since) continue;
        console.log(`[ach] sbloccato: ${a.name}`);
        notify.push({ ...base, kind: 'ach', label: t('Obiettivo sbloccato'), title: a.name, text: a.description, icon: a.icon });
      }
    }
  }
}

// The game is gone: record the play time and tell the launcher (to its page, or just drop the "playing" bar).
function finish(token) {
  if (session !== token) return;
  if (token.muted) leftMuted.add(token.game.id);
  console.log(`[game] chiuso ${token.game.title} dopo ${Math.round((Date.now() - token.started) / 60000)} min`);
  endSession(token);
  integrations.gameEvent({ id: token.game.id, title: token.game.title, state: 'stop' });
  recordPlay(token.game.id, Math.round((Date.now() - token.started) / 60000));
  sendState(token.game.id, token.away ? 'closed' : 'exited');
  if (!token.away) front();
}
// Windows often refuses win.focus() when another program is in front (the pad gives us no input event): the helper insists.
function front() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.moveTop(); win.focus();
  focusWindow(win).catch(() => {});
}

// The running game, checked live (a game closed from outside ends its session here). null when none.
async function runningGame() {
  const s = session;
  if (!s?.started) return null;
  if (await detector(s.game)()) return { id: s.game.id, title: s.game.title };
  finish(s);
  return null;
}

// Overlay "Libreria": the game waits, muted, while the launcher is in front.
function toLibrary() {
  const s = session;
  if (!s?.started) return;
  if (!s.away) { s.away = true; s.muted = !!settings.muteAway; if (s.muted) setMuted(s.game, true); }
  sendState(s.game.id, 'away');
  s.settling = true; // the game may take the front back meanwhile: that is not the player going back to it
  // Over the game, which may be topmost itself: on top until the front is ours.
  if (win) { win.setAlwaysOnTop(true, 'screen-saver'); front(); }
  overlay.hide(); // after the launcher took the front: hiding first hands it back to the game
  syncPause(s);
  settle(s).catch((e) => console.error('library focus failed', e));
}
async function settle(s) {
  const active = () => session === s && !!s.away && !!win;
  const ok = await takeFront({ focus: () => focusWindow(win), stolen: () => isForeground(s.game), active, pause: () => wait(250) });
  s.settling = false;
  if (session === s) win?.setAlwaysOnTop(false);
  if (!active()) return;
  console.log(`[game] in libreria${ok ? '' : ', ma il primo piano non è di Dexco'}`);
  if (!ok) await backInGame(s); // never a paused, muted game in front
}
// The game is in front again without "Riprendi" (Alt+Tab, or it took the front itself): count it as resuming.
async function backInGame(s) {
  if (!s?.away || s.settling || !(await isForeground(s.game)) || session !== s || !s.away) return;
  s.away = false;
  syncPause(s);
  unmute(s);
  sendState(s.game.id, 'running');
}

// While the launcher is in front, the game's processes are suspended (like a console's home menu): the story
// does not go on, and the controller doesn't move the game too (games read it even without the focus).
// The overlay leaves the game running. Not for games with an anti-cheat, which could kick the player for it.
// Brings the game to the state it should be in now. One call at a time: suspending twice needs two resumes.
function syncPause(s) {
  const want = () => session === s && !s.closing && !!settings.freezeAway && s.away;
  s.pausing = (s.pausing || Promise.resolve()).then(async () => {
    if (SMOKE || want() === !!s.frozen) return;
    if (!s.frozen) {
      if (await s.antiCheat) return console.log('[game] anti-cheat trovato, il gioco non viene messo in pausa');
      if (!want()) return;
      s.frozen = await freezeGame(s.game); // how to resume it, or null
      console.log(`[game] ${s.frozen ? 'in pausa' : 'non messo in pausa (accesso negato)'}`);
    } else {
      await gamepad.released();
      if (want()) return;
      const resume = s.frozen;
      s.frozen = null;
      await resume();
      console.log('[game] ripreso dalla pausa');
    }
  }).catch((e) => console.error('pause failed', e)).then(tellFeatures);
  return s.pausing;
}
// The official features follow the game being played: running, paused (or left for the library), gone.
function tellFeatures() {
  const s = session;
  features.session(s?.started && !SMOKE && !asleep ? { game: s.game, started: s.started, paused: !!s.frozen || !!s.away } : null);
}

// The PC asleep is not time played: the session starts that much later, and the features stop meanwhile.
let asleep = 0;
function slept() { asleep ||= Date.now(); tellFeatures(); }
function woke() {
  if (asleep && session?.started) session.started += Date.now() - Math.max(asleep, session.started);
  asleep = 0;
  tellFeatures();
}

// Overlay closed over a running game: back in front (Windows may pick the launcher instead).
async function overlayGone() {
  const s = session;
  if (SMOKE || !s?.started || s.away) return;
  if (!(await focusGame(s.game)) && session === s && !s.away && !overlay.isOpen()) focusGame(s.game);
}

// Back to the game: unmuted, black launcher behind it, game window in front.
async function resumeGame() {
  const s = session;
  overlay.hide();
  if (!s?.away) return;
  s.away = false;
  await syncPause(s);
  if (session !== s) return; // it closed meanwhile: `finish` has told the launcher
  unmute(s);
  sendState(s.game.id, 'running');
  toGame(s.game, s).catch((e) => console.error('focus failed', e));
}

// Game window to the front, for the first minutes: see followWindow.
function toGame(game, token) {
  win?.setAlwaysOnTop(false);
  const until = Date.now() + START_TIMEOUT;
  return followWindow({
    look: () => gameWindow(game),
    focus: () => focusGame(game),
    minimize: () => { console.log('[game] il gioco non è in primo piano: riduco il launcher'); win?.minimize(); },
    ours: () => !!win?.isFocused(),
    active: () => session === token && !token.away && !token.closing && Date.now() < until,
    busy: () => overlay.isOpen(),
    pause: () => wait(1500),
  });
}

// Close the running game: politely first (it can save on exit), then forced. Waits until it is gone.
async function closeGame() {
  const s = session;
  if (!s?.started) return;
  s.closing = true;
  overlay.hide();
  await syncPause(s); // a suspended process may not take the close
  unmute(s);
  if (s.away) focusGame(s.game); // a game asked to quit may show its own "save and quit?" first
  const how = await killGame(s.game);
  console.log(`[game] chiusura ${s.game.title}: ${{ closed: 'chiuso dal gioco', killed: 'arrestato', failed: 'non arrestato' }[how]}`);
  const isRunning = detector(s.game);
  for (let t = 0; t < 10 && (await isRunning()); t++) await wait(500);
  if (how === 'failed' && (await isRunning())) { s.closing = false; front(); sendState(s.game.id, 'stuck'); return; }
  finish(s);
}

// It could not even start: no wait for START_TIMEOUT.
function launchFailed(id) {
  if (session?.game.id !== id || session.started) return;
  endSession(session);
  sendState(id, 'failed');
}

// Returns true when the launch is tracked (the renderer then waits for 'game:state').
async function launch(id) {
  const game = games.find((g) => g.id === id);
  if (!game) throw new Error(`Gioco non trovato: ${id}`);
  const { type, target, args = [], cwd } = game.launch;
  if (game.installed) recordPlay(id); // an install is not a play
  if (type === 'uri') {
    await shell.openExternal(target);
  } else if (type === 'exe') {
    const child = spawn(target, args, { cwd: cwd || path.dirname(target), detached: true, stdio: 'ignore' });
    child.on('error', (e) => {
      console.error('launch failed', id, e.message);
      // Windows refuses to spawn what asks for administrator rights: opened as from Explorer, which shows the prompt.
      if (e.code === 'EACCES' && !args.length) return shell.openPath(target).then((err) => { if (err) launchFailed(id); });
      launchFailed(id);
    });
    child.unref();
  } else {
    throw new Error(`Tipo di avvio sconosciuto: ${type}`);
  }
  integrations.gameEvent({ id, title: game.title, state: 'start' });
  if (SMOKE) return false;
  // Untracked (shortcuts; installs of games not on disk yet): only lastPlayed is recorded.
  if (!game.installed || !detector(game)) { win?.minimize(); return false; }
  const token = { game, started: null };
  session = token;
  watch(game, token).catch((e) => { console.error('watch failed', e); if (session === token) { endSession(token); sendState(id, 'failed'); } });
  return true;
}

// Overlay button (keyboard shortcut, Xbox button, View+Menu): over a running game it opens the overlay,
// otherwise it brings the launcher to the front.
async function toggleOverlay() {
  if (overlay.isOpen()) return overlay.hide();
  // Back in the library (game left running): no overlay there, the launcher is what's shown.
  const g = session?.started && !session.away && games.find((x) => x.id === session.game.id);
  if (!g) {
    console.log(`[overlay] ${session?.away ? 'in libreria' : `nessun gioco in corso${session ? ' (ancora in avvio)' : ''}`}: mostro il launcher`);
    return front();
  }
  console.log(`[overlay] apro su ${g.title}`);
  const s = session;
  const info = await overlayInfo(g, { startedAt: s.started, canClose: !!g.installDir, away: false, volume: await getVolume(g) });
  if (session === s && !s.away) await overlay.show(info); // unless the game closed meanwhile
}

// One helper at a time, always with the last value asked: a held button sends many, and the last one must win.
let volume = null, volumeBusy = false; // { game, pct }
async function changeVolume(game, pct) {
  volume = { game, pct };
  if (volumeBusy) return;
  volumeBusy = true;
  while (volume) { const v = volume; volume = null; await setVolume(v.game, v.pct); }
  volumeBusy = false;
}

// What saves clips from the overlay: Dexco's own when installed, otherwise Medal.
const clipper = () => features.get('clips') || features.get('medal');
async function overlayInfo(g, extra) {
  const art = g.images?.cover || g.images?.hero;
  return {
    id: g.id, title: g.title, images: g.images || {}, stats: g.stats || {},
    clips: clipper()?.info() || null, swapAB: !!settings.swapAB,
    palette: await gameColors(art), ...extra,
  };
}

// Settings previews, no game needed: the overlay and an achievement pop-up as they look for a game.
async function previewOverlay(id) {
  const g = games.find((x) => x.id === id) || games[0];
  if (!g) return;
  overlay.show(await overlayInfo(g, { startedAt: Date.now() - 42 * 60000, canClose: false, away: true, volume: null, preview: true }));
}
async function previewNotify(id, delay = 0) {
  // With a delay the test runs inside a game: it uses the game being played, so switch to it meanwhile.
  if (delay) { await new Promise((r) => setTimeout(r, delay)); if (session?.started) id = session.game.id; }
  const g = games.find((x) => x.id === id) || games[0];
  console.log(`[notify] prova su ${g?.title}`);
  const art = g?.images?.hero || g?.images?.cover;
  const ach = g ? ((await libraries.details(g.id))?.achievements || []).find((a) => a.icon) : null;
  notify.push({ kind: 'ach', label: t('Obiettivo sbloccato'), title: ach?.name || t('Obiettivo di prova'), text: ach?.description || t('Così appare un obiettivo sbloccato mentre giochi.'), icon: ach?.icon, art, palette: await gameColors(art) });
}

// Integration panels: main keeps the views in step with the running integrations; Dexco's own windows
// (launcher, overlay) get the list for their buttons and badges. Integration pages never get it.
const ownWindows = () => BrowserWindow.getAllWindows().filter((w) => !integrations.isIntegration(w.webContents));
function broadcastPanels() { const s = panels.status(); for (const w of ownWindows()) w.webContents.send('panels:status', s); }
function syncPanels() {
  const list = integrations.panels();
  panels.sync(list);
  for (const p of list) panels.setBadge(p.id, p.badge);
}
const integrationsChanged = () => win?.webContents.send('integrations:changed');
// What Settings › Community shows: no manifest, no folders; permissions as [italianKey, params] lines.
const integrationsList = () => integrations.list().map((i) => ({
  id: i.id, name: i.name, author: i.author, version: i.version, ok: i.ok, error: i.error, errorParams: i.errorParams,
  // Consent always lists everything it asks for (a diff could hide what new files mean with launch: exe).
  enabled: i.enabled, state: i.state, requested: i.ok ? i.requested : null, permissions: i.ok ? describePermissions(i.requested) : [],
}));

function createWindow() {
  const fullscreen = process.argv.includes('--fullscreen') || !!settings.fullscreen;
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    frame: false,
    fullscreen,
    show: !SMOKE,
    backgroundColor: '#0b0d12',
    icon: path.join(__dirname, '..', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js') },
  });
  lockWindow(win);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  win.on('closed', () => { win = null; app.quit(); }); // hidden windows (overlay, notifications, integrations) must not keep the app alive, and a game paused
  win.on('blur', () => setTimeout(() => backInGame(session), 600));
}

// Icon in the notification area (behind the taskbar's arrow): a click does what the Xbox button does.
let tray = null; // kept here: a collected Tray takes its icon away
function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'tray.png')); // the simpler drawing at 32 px
  tray = new Tray(icon);
  tray.setToolTip('Dexco');
  tray.on('click', toggleOverlay);
  // Built at each opening, so it follows the language.
  tray.on('right-click', () => tray.popUpContextMenu(Menu.buildFromTemplate([
    { label: t('Apri'), click: toggleOverlay },
    { label: t('Esci'), click: () => win?.close() },
  ])));
}

// Tell every window (launcher, overlay, notifications) to reload the community theme CSS.
const themeChanged = () => { for (const w of ownWindows()) w.webContents.send('theme:changed'); };
let themeTimer = null;
function watchThemes() {
  try {
    fs.watch(communityDir('themes'), { recursive: true }, () => { clearTimeout(themeTimer); themeTimer = setTimeout(themeChanged, 500); }).on('error', () => {});
  } catch (e) { console.error('themes watch', e.message); }
}

function setupIpc() {
  ipcMain.handle('games:list', () => games);
  ipcMain.handle('games:refresh', () => refresh());
  ipcMain.handle('games:launch', (_e, id) => launch(id));
  ipcMain.handle('games:cancel', () => { if (!session?.started) endSession(session); });
  ipcMain.handle('overlay:hide', () => overlay.hide());
  ipcMain.handle('overlay:hidden', () => overlay.hidden());
  ipcMain.handle('game:close', () => closeGame());
  ipcMain.handle('game:running', () => runningGame());
  ipcMain.handle('game:resume', () => resumeGame());
  ipcMain.handle('game:library', () => toLibrary());
  ipcMain.handle('game:volume', (_e, pct) => session?.started && changeVolume(session.game, Math.max(0, Math.min(100, Number(pct) || 0))));
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), electron: process.versions.electron, themes: THEMES, dataDir: app.getPath('userData') }));
  ipcMain.handle('app:openData', () => shell.openPath(app.getPath('userData')));
  ipcMain.handle('clips:list', (_e, id) => { const g = games.find((x) => x.id === id); return g && clipper() ? mediaFiles.media(g.title, features.has('clips')) : []; });
  ipcMain.handle('clips:capture', (_e, kind) => clipper()?.capture(kind === 'shot' ? 'shot' : 'clip') ?? false);
  ipcMain.handle('features:list', () => features.list());
  ipcMain.handle('features:set', async (_e, id, on) => { await features.set(String(id), on === true); return features.list(); });
  ipcMain.handle('preview:overlay', (_e, id) => previewOverlay(String(id || '')));
  ipcMain.handle('preview:notify', (_e, id, delay) => previewNotify(String(id || ''), Math.min(60000, Number(delay) || 0)));
  ipcMain.handle('win:minimize', () => win?.minimize());
  ipcMain.handle('win:maximize', () => { if (!win) return; if (win.isFullScreen()) win.setFullScreen(false); else if (win.isMaximized()) win.unmaximize(); else win.maximize(); });
  ipcMain.handle('win:close', () => win?.close());
  ipcMain.handle('manual:pick', () => manualPick());
  ipcMain.handle('manual:add', (_e, title, args) => manualAdd(title, args));
  ipcMain.handle('manual:remove', (_e, id) => setManual(manual.filter((m) => m.id !== String(id))).then(() => true));
  ipcMain.handle('games:details', (_e, id) => libraries.details(String(id)));
  ipcMain.handle('image:palette', (_e, url) => palette(String(url || '')));
  ipcMain.handle('settings:get', () => settings);
  // Panels: shown in the window that asks (launcher page or overlay card), at the given bounds.
  const sender = (e) => BrowserWindow.fromWebContents(e.sender);
  ipcMain.handle('update:check', () => updater.check());
  ipcMain.handle('update:install', () => updater.install());
  ipcMain.handle('intro:mode', () => (!SMOKE && stream.launchedByStream() ? 'wait' : 'now'));
  ipcMain.handle('themes:list', () => listThemes());
  // Community: integrations, their panels, folders, the local endpoint.
  ipcMain.handle('integrations:list', () => integrationsList());
  // `shown`: the permissions the consent dialog listed; anything else asked for meanwhile is refused.
  ipcMain.handle('integrations:enable', async (_e, id, shown) => { await integrations.enable(String(id), { shown: shown ?? null }); return integrationsList(); });
  ipcMain.handle('integrations:disable', (_e, id) => { integrations.disable(String(id)); return integrationsList(); });
  ipcMain.handle('panels:status', () => panels.status());
  ipcMain.handle('panel:show', (e, id, b) => { const w = sender(e); return !!w && panels.show(w, String(id), b); });
  ipcMain.handle('panel:bounds', (_e, b) => panels.setBounds(b));
  ipcMain.handle('panel:hide', (e) => panels.hide(sender(e)));
  ipcMain.handle('community:openFolder', (_e, kind) => (kind === 'themes' || kind === 'integrations') && shell.openPath(communityDir(kind)));
  ipcMain.handle('community:guide', () => shell.openExternal(COMMUNITY_GUIDE));
  // Port and token only while the endpoint is on; the last start error if it could not start.
  ipcMain.handle('localApi:info', async () => {
    await localApiBusy;
    if (!settings.localApi) return { enabled: false, error: null };
    return { enabled: true, running: !!localApiServer, port: localApiServer?.port || LOCAL_API_PORT, token: settings.localApiToken, error: localApiError };
  });
  ipcMain.handle('themes:css', () => communityThemes.themeCss(activeTheme()));
  ipcMain.handle('settings:set', async (_e, patch) => {
    delete patch.features; // changed only by features:set
    settings = { ...settings, ...patch };
    writeJson('settings.json', settings);
    features.settings(patch);
    if ('lang' in patch) setLang(settings.lang);
    notifyStyle();
    applyAutostart();
    if ('fullscreen' in patch) win?.setFullScreen(!!settings.fullscreen);
    if ('theme' in patch || 'communityTheme' in patch) themeChanged();
    if (session?.away && 'freezeAway' in patch) syncPause(session); // for the game waiting now too
    if (session?.away && 'muteAway' in patch) { session.muted = !!settings.muteAway; setMuted(session.game, session.muted); }
    if ('localApi' in patch) await syncLocalApi();
    return settings;
  });
}

async function smoke() {
  // Integration pages log on their own as [int:<id>] (host.js); [renderer] is for Dexco's pages only.
  app.on('web-contents-created', (_e, wc) => wc.on('console-message', (e) => { if (e.level === 'error' && !integrations.isIntegration(wc)) console.error('[renderer]', e.message); }));
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') console.error('[renderer]', e.message);
  });
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  const list = await refresh();
  if (process.env.DEXCO_SHOTS) await shots(process.env.DEXCO_SHOTS, list);
  console.log(`[smoke] ok: ${list.length} giochi, sorgenti: ${[...new Set(list.map((g) => g.source))].join(', ') || 'nessuna'}`);
  // Manual game: added from the picked exe, listed in Settings > Libreria, then removed (nothing written in smoke).
  pickedExe = process.execPath;
  await manualAdd('  Gioco di prova  ', ' run "C:\\a b\\g.exe" --x="1 2" ');
  const mg = games.find((x) => x.source === 'manual');
  await win.webContents.executeJavaScript("st.stack.push('settings'); sset.cat = settingCats().findIndex((c) => c.id === 'library')");
  const row = await win.webContents.executeJavaScript("settingCats().find((c) => c.id === 'library').rows().some((r) => r.label === 'Gioco di prova')");
  await setManual([]);
  await win.webContents.executeJavaScript("st.stack.pop()");
  console.log(`[smoke] gioco manuale: ${mg?.title}|${mg?.launch.type}|args=${JSON.stringify(mg?.launch.args)}|cmd seguito=${!!manualGame({ exe: path.join(process.env.SystemRoot, 'System32', 'cmd.exe') }).installDir}|riga=${row}|rimosso=${!games.some((x) => x.source === 'manual')}|senza scelta=${manualAdd('x')}`);
  // Overlay window loads and opens with a game (no game needs to run).
  const g = list[0];
  if (g) {
    session = { game: g, started: Date.now() };
    await toggleOverlay();
    await wait(800);
    const ow = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('overlay.html'));
    const state = await ow?.webContents.executeJavaScript("document.body.classList.contains('on') + ' ' + document.getElementById('o-title').innerHTML.slice(0, 40)");
    console.log(`[smoke] overlay: ${state}`);
    await notify.push({ kind: 'ach', label: t('Obiettivo sbloccato'), title: t('Prova'), text: 'Notifica di prova', palette: { accent: '#e05a4a', bg: '#1a0e0c' }, art: g.images?.hero });
    await wait(900);
    const nw = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('notify.html'));
    console.log(`[smoke] notify: ${await nw?.webContents.executeJavaScript("document.querySelectorAll('.note').length + ' ' + document.querySelector('.note b')?.textContent")}`);
    session = null;
    // Dialog with text fields: Enter in a field confirms with the typed values.
    const dlg = await win.webContents.executeJavaScript(`(async () => { const p = ask('t', 'x', 'ok', [{ label: 'a' }, { label: 'b', secret: true }]);
      const i = document.querySelectorAll('#ask-fields input'); i[0].value = '123'; i[1].value = 'sec';
      i[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return JSON.stringify(await p) + ' ' + i[1].type; })()`);
    console.log(`[smoke] dialogo campi: ${dlg}`);
  }
  await smokeCommunity();
  await smokeIntegrations();
  // app.quit() sometimes leaves the smoke process hanging after 'quit' (also before integrations existed):
  // run the quit cleanup ourselves and end the process.
  app.emit('will-quit', { preventDefault() {} });
  process.reallyExit(0);
}

// Community themes: copy the example theme into the throw-away community root, pick it, read the color it sets.
async function smokeCommunity() {
  const example = path.join(__dirname, '..', '..', '..', 'examples', 'themes', 'neon-night');
  if (!fs.existsSync(example)) return console.log('[smoke] tema: esempio non trovato');
  fs.cpSync(example, path.join(communityDir('themes'), 'neon-night'), { recursive: true });
  const list = listThemes();
  console.log(`[smoke] temi: ${list.map((p) => `${p.id}=${p.ok ? 'ok' : p.error}`).join(', ')}`);
  await win.webContents.executeJavaScript("save({ theme: 'community', communityTheme: 'neon-night' })");
  // Read from <html>: on <body> --accent is animated and may not have finished. Poll until two reads agree.
  const read = () => win.webContents.executeJavaScript(`(() => { const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), m = /^rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/.exec(v);
    return m ? '#' + m.slice(1, 4).map((n) => (+n).toString(16).padStart(2, '0')).join('') : v; })()`);
  let accent = '', prev = null;
  for (let i = 0; i < 20 && accent !== prev; i++) { await wait(600); prev = accent; accent = await read(); }
  console.log(`[smoke] tema: ${accent}`);
}

// Integrations: the example plus three made on the spot (broken JSON, endless loop, one that tries to get
// out of its sandbox). After 12 s: states, the example's game in the library, Dexco still answering.
async function smokeIntegrations() {
  const root = communityDir('integrations');
  const example = path.join(__dirname, '..', '..', '..', 'examples', 'integrations', 'hello-notify');
  if (fs.existsSync(example)) fs.cpSync(example, path.join(root, 'hello-notify'), { recursive: true });
  const make = (id, manifest, main) => {
    fs.mkdirSync(path.join(root, id), { recursive: true });
    fs.writeFileSync(path.join(root, id, 'integration.json'), typeof manifest === 'string' ? manifest : JSON.stringify({ id, name: id, version: '1.0.0', main: 'main.js', ...manifest }));
    if (main) fs.writeFileSync(path.join(root, id, 'main.js'), main);
  };
  make('bad-json', '{ "id": "bad-json", ', 'console.log("never")');
  // A panel that is a local file (accepted in smoke runs only): its title gives the unread badge.
  const demo = path.join(root, 'panel-demo', 'panel.html');
  make('panel-demo', { permissions: { panel: { url: pathToFileURL(demo).href, title: 'Demo' } } }, '// panel only');
  fs.writeFileSync(demo, '<title>(2) Demo</title>');
  make('looper', {}, 'while (true) {}');
  make('sneaky', { permissions: { files: ['%TEMP%'], registry: ['HKCU\\Software\\DexcoSmoke'] } }, String.raw`
    const out = (what, p) => p.then((v) => console.log('sneaky ' + what + ': RIUSCITO ' + String(v).slice(0, 60)), (e) => console.log('sneaky ' + what + ': rifiutato (' + e.message + ')'));
    out('fetch https://example.com', fetch('https://example.com/'));
    out('read C:\\Windows\\win.ini', dexco.files.read('C:\\Windows\\win.ini'));
    out('read %TEMP%\\..\\..\\..\\..\\Windows\\win.ini', dexco.files.read('%TEMP%\\..\\..\\..\\..\\Windows\\win.ini'));
    out('registry HKEY_CURRENT_USER', dexco.registry.read('HKEY_CURRENT_USER\\Software\\DexcoSmoke', 'x'));
    out('notify', dexco.notify({ title: 'x' }));
    out('games.set', dexco.games.set([]));
    out('fetch file:///C:/Windows/win.ini', fetch('file:///C:/Windows/win.ini').then((r) => r.text()));
  `);
  for (const i of integrations.list()) {
    if (i.ok) await integrations.enable(i.id).catch((e) => console.error('[smoke] enable', i.id, e.message));
  }
  await wait(12000);
  console.log(`[smoke] integrazioni: ${integrations.list().map((i) => `${i.id}=${i.ok ? i.state : 'non valida (' + i.error + ')'}`).join(', ')}`);
  console.log(`[smoke] gioco integrazione: ${games.some((g) => g.id === 'hello-notify:demo')}`);
  // A game starts: the example answers with a notification card (kind 'integration', its name as `where`).
  integrations.gameEvent({ id: 'smoke:test', title: 'Smoke Game', state: 'start' });
  await wait(1500);
  const nw = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('notify.html'));
  const card = await nw?.webContents.executeJavaScript("[...document.querySelectorAll('.note.int')].map((n) => n.querySelector('.where').textContent + ' | ' + n.querySelector('b').textContent).pop() || 'nessuna'");
  console.log(`[smoke] notifica integrazione: ${card}`);
  // Dexco still answers while an integration is stuck: the launcher page and a fresh overlay round trip.
  const t0 = Date.now();
  const pong = await Promise.race([win.webContents.executeJavaScript('1 + 1'), wait(3000).then(() => 'timeout')]);
  const g = games[0];
  let ov = 'nessun gioco';
  if (g) {
    overlay.hide(); // may still be open from the first overlay check
    session = { game: g, started: Date.now() };
    await toggleOverlay();
    await wait(800);
    const ow = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('overlay.html'));
    ov = await ow?.webContents.executeJavaScript("document.body.classList.contains('on') + ' pannelli=' + [...document.querySelectorAll('[data-act=panel]')].map((b) => b.textContent).join(',')");
    overlay.hide();
    session = null;
  }
  console.log(`[smoke] reattiva: launcher=${pong} in ${Date.now() - t0} ms, overlay=${ov}`);
  await smokePanel();
  await smokeLanguage();
  integrations.stopAll();
}

// Panel of the panel-demo integration (a local file, smoke only): badge from its title, opened from the home.
async function smokePanel() {
  const js = (code) => win.webContents.executeJavaScript(code);
  const badge = panels.status().find((p) => p.id === 'panel-demo')?.badge;
  const btn = await js("[...document.querySelectorAll('.pn-btn')].map((b) => b.title + '=' + b.querySelector('.pn-badge').textContent).join(', ')");
  await js("openPanel('panel-demo')");
  await wait(1500);
  const frame = await js('JSON.stringify(pnRect())');
  console.log(`[smoke] pannello: mostrato=${panels.isShownIn(win)} frame=${frame} badge=${badge} pulsanti=${btn || 'nessuno'}`);
  await js('back()');
}

// Language: with English (the default) no Italian text may be left on the main pages or in settings
// (Community included, with the smoke's integrations listed). Words that are the same in English
// ("Controller", "Community") are not left-overs.
async function smokeLanguage() {
  const left = await win.webContents.executeJavaScript(`(async () => {
    await loadCommunity();
    const seen = new Set(), grab = () => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode());) { const k = n.nodeValue.trim(); if (k && n.parentElement.offsetParent !== null) seen.add(k); } };
    grab(); openSettings(); await loadCommunity(); for (let i = 0; i < settingCats().length; i++) { sset.cat = i; drawSettings(); grab(); } closeSettings();
    return LANG + ' ' + JSON.stringify([...seen].filter((k) => (DICT[k] && DICT[k][0] !== k) || /\\b(il|della|giochi|gioco|non|per|che|sono|ancora)\\b/i.test(k)));
  })()`);
  console.log(`[smoke] lingua, testi non tradotti: ${left}`);
  const rows = await win.webContents.executeJavaScript("communityRows().map((r) => r.label + ' [' + (r.value || r.btn || (r.on ? 'on' : 'off')) + '] ' + (r.desc || '').replace(/\\n/g, ' / ')).join(' | ')");
  console.log(`[smoke] community: ${rows}`);
  // Consent dialog for an integration (cancelled: nothing changes).
  const consent = await win.webContents.executeJavaScript(`(async () => { const p = integrationOn(st.comm.ints.find((x) => x.id === 'sneaky'));
    const txt = $('ask-title').textContent + ' / ' + $('ask-text').textContent.replace(/\\n/g, ' '); answer(false); await p; return txt; })()`);
  console.log(`[smoke] consenso: ${consent}`);
  const panelLine = await win.webContents.executeJavaScript("(st.comm.ints.find((x) => x.id === 'panel-demo')?.permissions || []).map(([k, p]) => t(k, p)).join(', ')");
  console.log(`[smoke] consenso pannello: ${panelLine}`);
  // The manifest asks for something other than what the dialog showed: refused.
  const changed = await integrations.enable('sneaky', { shown: { notify: true } }).then(() => 'accettato', (e) => e.message);
  console.log(`[smoke] permessi cambiati: ${changed}`);
}

// README screenshots (smoke run with DEXCO_SHOTS=<folder>): home, library, a game, settings, overlay, notifications.
async function shots(dir, list) {
  const fs = require('fs');
  fs.mkdirSync(dir, { recursive: true });
  const js = (code) => win.webContents.executeJavaScript(code);
  const snap = async (w, name) => fs.writeFileSync(path.join(dir, name), (await w.webContents.capturePage()).toPNG());
  win.setContentSize(1600, 900); win.center();
  await wait(4500); // start-up animation
  await snap(win, 'home.png');
  await js('openLibrary()'); await wait(1200); await js('libFocus(0)'); await wait(700); await snap(win, 'library.png');
  await js('back()'); await wait(900);
  await js('openDetail(st.home[0])'); await wait(2000); await snap(win, 'game.png');
  await js('back()'); await wait(900);
  await js('openSettings(); sset.cat = 1; drawSettings()'); await wait(800); await snap(win, 'settings.png');
  await js('closeSettings()');
  const g = list.find((x) => x.id === (lastPlayedId() || '')) || list[0];
  session = { game: g, started: Date.now() - 47 * 60000 };
  await toggleOverlay(); await wait(1200);
  const ow = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('overlay.html'));
  if (ow) await snap(ow, 'overlay.png');
  overlay.hide(); session = null; await wait(500);
  await notify.push({ kind: 'ach', label: t('Obiettivo sbloccato'), title: 'Master Angler', text: 'Catch every fish in the lake.', palette: await gameColors(g.images?.hero), art: g.images?.hero });
  await wait(1200);
  const nw = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('notify.html'));
  if (nw) { await nw.webContents.executeJavaScript("for (const n of queue.splice(0)) document.getElementById('stack').append(card(n))"); await wait(900); await snap(nw, 'notifications.png'); }
  console.log(`[smoke] screenshot in ${dir}`);
}
const lastPlayedId = () => games.filter((g) => g.installed).sort((a, b) => (Date.parse(b.stats?.lastPlayed) || 0) - (Date.parse(a.stats?.lastPlayed) || 0))[0]?.id;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return createWindow();
    if (argv.includes('--fullscreen')) win.setFullScreen(true);
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(() => {
    const had = { settings: readJson('settings.json', null), games: readJson('games.json', null), epic: !!readJson('epic.json', null), medal: fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'Medal', 'Medal.exe')) };
    settings = { ...DEFAULT_SETTINGS, ...had.settings };
    if (!settings.features) { settings.features = features.inherited(had) || {}; writeJson('settings.json', settings); }
    setLang(settings.lang);
    notifyStyle();
    ownStats = readJson('stats.json', {});
    games = readJson('games.json', []);
    manual = [].concat(readJson('manual.json', [])).filter((m) => m?.id && m.title && m.exe);
    setupIpc();
    features.init({
      getSettings: () => settings,
      saveSettings: (patch) => { settings = { ...settings, ...patch }; writeJson('settings.json', settings); },
      hideOverlay: () => overlay.hide(), window: () => win, front, playing: () => session,
      t, preload: path.join(__dirname, '..', 'preload.js'), lockWindow, media: mediaFiles, gameWindow, HELPER, pressKey, focusWindow, showDesktop, display,
      files: extensions.store({
        root: communityDir('extensions'),
        // Run from the source: the files next to it, no download.
        read: app.isPackaged ? extensions.online(net.fetch, app.getVersion()) : (id, name) => fs.promises.readFile(path.join(__dirname, '..', '..', 'extensions', id, name)),
      }),
      forget: (name) => fs.rmSync(file(name), { force: true }),
      changed: () => { themeChanged(); win?.webContents.send('features:changed'); },
      notify: async (g, n) => { const art = g.images?.hero || g.images?.cover; notify.push({ ...n, art, palette: await gameColors(art) }); },
    });
    overlay.onHidden(() => overlayGone().catch((e) => console.error('overlay close', e)));
    panels.init({ smoke: SMOKE, onChange: broadcastPanels });
    integrations.init({
      root: communityDir('integrations'), dataRoot: communityDir('integrations-data'), appVersion: app.getVersion(),
      getSettings: () => settings,
      saveSettings: (patch) => { settings = { ...settings, ...patch }; writeJson('settings.json', settings); },
      notify,
      onGamesChanged: integrationGamesChanged,
      onPanelsChanged: syncPanels,
      onChange: () => { syncPanels(); integrationsChanged(); }, // started, stopped or failed
      reserved: [...libraries.sources, 'manual'],
      // Never readable or launchable by an integration, whatever it declares: Dexco's own data.
      denyRoots: [app.getPath('userData'), path.dirname(communityDir('integrations'))],
      smoke: SMOKE,
    });
    watchThemes();
    syncLocalApi();
    if (!SMOKE) applyAutostart();
    createWindow();
    if (SMOKE) return smoke();
    createTray();
    console.log(`[app] avvio versione ${app.getVersion()}`);
    if (!globalShortcut.register(OVERLAY_KEY, toggleOverlay)) console.error('shortcut taken', OVERLAY_KEY);
    // Pad input to the overlay while it is open; on the launcher's panel page (the web page has
    // the focus, so the launcher doesn't see the pad) B goes back.
    const pad = gamepad.start({
      onToggle: toggleOverlay,
      onNav: (a) => {
        if (settings.swapAB && (a === 'ok' || a === 'back')) a = a === 'ok' ? 'back' : 'ok'; if (overlay.isOpen()) overlay.send(a); else if (a === 'back') win?.webContents.send('pad:back'); },
      onPresence: features.presence,
      wantNav: () => overlay.isOpen() || (!!win && panels.isShownIn(win)),
    });
    display.watch(win, powerMonitor);
    powerMonitor.on('suspend', () => { pad.slept(); slept(); });
    powerMonitor.on('resume', woke);
    const startUpdater = () => updater.init((ch, data) => win?.webContents.send(ch, data));
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', startUpdater); else startUpdater();
    // Moonlight connected (Sunshine's log): replay the start-up animation once the picture is on the
    // client, unless a game is on screen.
    stream.watch(() => setTimeout(() => {
      if (!win || session || win.isMinimized() || !win.isVisible()) return;
      console.log('[stream] client Moonlight connesso');
      win.webContents.send('intro:play');
    }, 1500));
    refresh();
    (function tick() { setTimeout(() => { refresh(); tick(); }, settings.refreshMinutes * 60000); })(); // re-reads interval each cycle
    libraries.watch(() => refresh());
  });

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    localApiServer?.stop();
    integrations.stopAll();
    features.stopAll();
    if (session?.started) recordPlay(session.game.id, Math.round((Date.now() - session.started) / 60000)); // Dexco closed while playing
    session?.frozen?.(); // never leave a game paused or muted behind us
    if (session?.away && session.muted) unmuteAtQuit(session.game);
  });
}
