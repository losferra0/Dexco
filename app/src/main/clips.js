// Clips, an official feature (see features.js). While a game runs, a hidden page (renderer/recorder.js) keeps its
// last seconds in memory: the game's window from Chromium, and three audio tracks (game, Discord, microphone)
// from glhelper. Nothing touches the disk until a clip is asked for (key or overlay): Videos\Dexco\<game>\.
const { app, BrowserWindow, globalShortcut, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');
const { t } = require('../renderer/i18n.js');
const { lockWindow } = require('./lockWindow');
const { gameWindow, HELPER } = require('./running');
const medal = require('./medal');

let ctx = null;  // { getSettings, notify(n), game(id), saveSettings }
let rec = null;  // { game, win, ready, audio, hwnd, live, timer, paused, key } for the running game
let asked = null; // capture waiting for the page: { kind, resolve }

const root = () => path.join(app.getPath('videos'), 'Dexco');
const folder = (title) => path.join(root(), String(title).replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 100) || 'Game');
// The path behind a file:// address the page sent, only when it is one of our clips or screenshots.
function own(url) {
  let p;
  try { p = path.resolve(fileURLToPath(String(url))); } catch { return null; }
  return p.toLowerCase().startsWith(root().toLowerCase() + path.sep) && ['.mp4', '.png'].includes(path.extname(p).toLowerCase()) ? p : null;
}
// Newest first: { type: 'clip' | 'shot', url, thumb, time, own }; own ones can be edited and deleted.
function media(title, limit = 400) {
  const dir = folder(title);
  const url = (f) => pathToFileURL(f.path).href;
  return [
    ...medal.files(dir, ['.mp4']).map((f) => ({ type: 'clip', url: url(f), thumb: null, time: f.time, own: true })),
    ...medal.files(dir, ['.png']).map((f) => ({ type: 'shot', url: url(f), thumb: url(f), time: f.time, own: true })),
    ...medal.media(title),
  ].sort((a, b) => b.time - a.time).slice(0, limit);
}
// Written under another name first: a full disk never leaves half a clip in the list.
function write(dir, name, ext, data) {
  fs.mkdirSync(dir, { recursive: true });
  let file = path.join(dir, name + ext);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${name} (${n})${ext}`);
  try { fs.writeFileSync(file + '.tmp', data); fs.renameSync(file + '.tmp', file); } catch (e) { fs.rmSync(file + '.tmp', { force: true }); throw e; }
  return pathToFileURL(file).href;
}
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`; };

// ---------- recording ----------
const tell = (r, type, data) => { if (!r.win.isDestroyed()) r.win.webContents.send('rec', type, data); };
const seconds = () => Math.max(10, Math.min(120, Number(ctx.getSettings().clipSeconds) || 30));

function begin(game) {
  const win = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), backgroundThrottling: false } });
  lockWindow(win);
  const r = rec = { game, win, audio: null, hwnd: null, live: false, paused: false, timer: null, key: null };
  r.ready = win.loadFile(path.join(__dirname, '..', 'renderer', 'recorder.html'));
  win.webContents.on('render-process-gone', () => { if (rec === r) { console.error('[clip] recorder page gone'); end(); } });
  r.ready.then(() => { if (rec !== r) return; listen(r); hotkey(r); follow(r); }, (e) => console.error('[clip]', e));
}
function end() {
  const r = rec;
  if (!r) return;
  rec = null;
  clearTimeout(r.timer);
  if (r.key) globalShortcut.unregister(r.key);
  r.audio?.stdin.end();
  if (!r.win.isDestroyed()) r.win.destroy();
  done(null);
}
// The game's window, looked up again now and then: games replace it (launcher, change of screen mode).
async function follow(r) {
  const { id } = await gameWindow(r.game).catch(() => ({}));
  if (rec !== r) return;
  if (r.audio.exitCode != null) listen(r); // it failed: again
  if (id && (id !== r.hwnd || !r.live)) { r.hwnd = id; tell(r, 'start', { source: `window:${id}:0`, seconds: seconds() }); }
  r.timer = setTimeout(() => follow(r), 5000);
}
function listen(r) {
  const s = ctx.getSettings();
  r.audio?.stdin.end();
  const child = spawn(HELPER, ['audio', path.resolve(r.game.installDir), 'g' + (s.clipDiscord ? 'd' : '') + (s.clipMic ? 'm' : '')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  r.audio = child;
  tell(r, 'audio-start');
  child.on('error', (e) => console.error('[clip] audio', e.message));
  child.stdin.on('error', () => { /* already gone */ });
  child.stderr.on('data', (d) => console.error('[clip] audio', String(d).trim()));
  child.stdout.on('data', (d) => { if (r.audio === child) tell(r, 'audio', d); });
}
function hotkey(r) {
  const want = ctx.getSettings().clipKey || null;
  if (r.key) globalShortcut.unregister(r.key);
  r.key = want && globalShortcut.register(want, () => capture('clip')) ? want : null;
  if (want && !r.key) console.error('[clip] shortcut taken', want);
}

// Saves the last seconds (or a screenshot) of the running game. Resolves true once the file is there.
async function capture(kind) {
  const r = rec;
  if (!r?.live || asked) return false;
  tell(r, 'save', kind);
  const data = await new Promise((resolve) => { asked = { kind, resolve }; setTimeout(() => done(null), 15000); });
  let ok = false;
  try { if (data) { write(folder(r.game.title), `${path.basename(folder(r.game.title))} ${stamp()}`, kind === 'shot' ? '.png' : '.mp4', data); ok = true; } } catch (e) { console.error('[clip] save', e); }
  console.log(`[clip] ${kind} ${ok ? 'saved' : 'not saved'}: ${r.game.title}`);
  ctx.notify(r.game, { kind: 'clip', label: t('Clip'), title: t(!ok ? 'Salvataggio non riuscito' : kind === 'shot' ? 'Screenshot salvato' : 'Clip salvata'), text: r.game.title });
  return ok;
}
function done(data) { const a = asked; asked = null; a?.resolve(data); }

const HANDLERS = {
  'rec:state': (e, live) => { if (rec && e.sender === rec.win.webContents) { rec.live = !!live; console.log(`[clip] ${live ? 'recording' : 'waiting for the window'}: ${rec.game.title}`); } },
  'rec:file': (e, data) => { if (rec && e.sender === rec.win.webContents) done(data ? Buffer.from(data) : null); },
  'clips:list': (_e, id) => { const g = ctx.game(id); return g ? media(g.title) : []; },
  'clips:capture': (_e, kind) => capture(kind === 'shot' ? 'shot' : 'clip'),
  'clips:read': (_e, url) => { const p = own(url); if (!p) throw new Error('not a clip'); return fs.promises.readFile(p); },
  // The shorter copy goes next to the clip it was made from, which stays as it is.
  'clips:copy': (_e, url, data) => { const p = own(url); if (!p) throw new Error('not a clip'); return write(path.dirname(p), path.parse(p).name.replace(/ \(\d+\)$/, ''), '.mp4', Buffer.from(data)); },
  'clips:trash': async (_e, url) => { const p = own(url); if (!p) return false; await shell.trashItem(p); return true; }, // to the Recycle Bin
  'clips:folder': () => { fs.mkdirSync(root(), { recursive: true }); return shell.openPath(root()); },
};

module.exports = {
  start(c) { ctx = c; for (const [k, fn] of Object.entries(HANDLERS)) ipcMain.handle(k, fn); },
  stop() { end(); for (const k of Object.keys(HANDLERS)) ipcMain.removeHandler(k); },
  settings(patch) {
    if (!rec) return;
    if ('clipKey' in patch) hotkey(rec);
    if ('clipMic' in patch || 'clipDiscord' in patch) listen(rec);
    if ('clipSeconds' in patch) tell(rec, 'seconds', seconds());
  },
  session(s) {
    const game = s?.game?.installDir ? s.game : null; // without a folder there is no way to tell its window and sound
    if (rec && rec.game.id !== game?.id) end();
    if (game && !rec) begin(game);
    if (rec && rec.paused !== !!s.paused) { const r = rec; r.paused = !!s.paused; r.ready.then(() => tell(r, 'pause', r.paused)); }
  },
  // For the overlay: the key, and whether there is something to save now.
  info: () => ({ clip: ctx.getSettings().clipKey, live: !!rec?.live }),
  own, folder,
};
