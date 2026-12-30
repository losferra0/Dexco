// Clips, an official feature (see features.js). While a game runs, a hidden page (recorder.js) keeps its
// last seconds in memory: the game's window and three audio tracks (game, Discord, microphone), from
// glhelper. Nothing touches the disk until a clip is asked for (key or overlay): Videos\Dexco\<game>\.
const { BrowserWindow, globalShortcut, ipcMain, sharedTexture, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

let ctx = null;  // what Dexco gives its features (features.init in main.js)
let rec = null;  // { game, win, ready, audio, video, chromium, hwnd, live, timer, paused, key, share } for the running game
let asked = null; // capture waiting for the page: { kind, resolve }

const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`; };

// ---------- recording ----------
const tell = (r, type, data) => { if (!r.win.isDestroyed()) r.win.webContents.send('rec', type, data); };
const seconds = () => Math.max(10, Math.min(120, Number(ctx.getSettings().clipSeconds) || 30));

function begin(game) {
  const win = new BrowserWindow({ show: false, webPreferences: { preload: ctx.preload, backgroundThrottling: false } });
  ctx.lockWindow(win);
  const r = rec = { game, win, audio: null, video: null, chromium: false, hwnd: null, live: false, paused: false, timer: null, key: null, share: null };
  r.ready = win.loadFile(path.join(__dirname, 'recorder.html'));
  win.webContents.on('render-process-gone', () => { if (rec === r) { console.error('[clip] recorder page gone'); end(); } });
  r.ready.then(() => { if (rec !== r) return; listen(r); hotkey(r); shareButton(r); follow(r); }, (e) => console.error('[clip]', e));
}
function end() {
  const r = rec;
  if (!r) return;
  rec = null;
  clearTimeout(r.timer);
  if (r.key) globalShortcut.unregister(r.key);
  r.audio?.stdin.end();
  r.video?.stdin.end();
  r.share?.stdin.end();
  if (!r.win.isDestroyed()) r.win.destroy();
  done(null);
}
// The game's window, looked up again now and then: games replace it (launcher, change of screen mode).
async function follow(r) {
  const { id } = await ctx.gameWindow(r.game).catch(() => ({}));
  if (rec !== r) return;
  if (r.audio.exitCode != null) listen(r); // it failed: again
  if (id && (id !== r.hwnd || !r.live)) {
    if (id === r.hwnd && r.video) fallback(r, 'no pictures');
    else { r.hwnd = id; if (r.chromium) chromium(r); else pictures(r); }
  }
  r.timer = setTimeout(() => follow(r), 5000);
}
// The window's pictures: from the helper, at 60 fps on any screen, or else from Chromium, which since Windows 11
// 24H2 may get about half of them (see class Video in glhelper.cs).
function chromium(r) { tell(r, 'start', { source: `window:${r.hwnd}:0`, seconds: seconds() }); }
function fallback(r, why) {
  console.error('[clip] pictures from Chromium:', why);
  r.chromium = true;
  r.video?.stdin.end();
  r.video = null;
  chromium(r);
}
function pictures(r) {
  r.video?.stdin.end();
  const child = spawn(ctx.HELPER, ['video', r.hwnd, String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const tex = [];
  let some = false, err = '';
  r.video = child;
  tell(r, 'pictures', seconds());
  const free = (i) => { if (child.stdin.writable) child.stdin.write(i + '\n'); };
  const gone = (why) => { if (r.video !== child || rec !== r) return; if (!some) return fallback(r, why); r.video = null; tell(r, 'pictures', null); }; // follow() starts again
  child.on('error', (e) => gone(e.message));
  child.on('exit', (code) => gone(`helper ${code} ${err}`));
  child.stdin.on('error', () => { /* already gone */ });
  child.stderr.on('data', (d) => { err += d; });
  readline.createInterface({ input: child.stdout }).on('line', async (line) => {
    const [what, i, a, w, h] = line.split(' ');
    if (what === 'tex') { const ntHandle = Buffer.alloc(8); ntHandle.writeBigUInt64LE(BigInt(a)); tex[i] = { ntHandle, codedSize: { width: Number(w), height: Number(h) } }; return; }
    if (r.video !== child || r.win.isDestroyed()) return;
    let t = null;
    try {
      const { ntHandle, codedSize } = tex[i];
      t = sharedTexture.importSharedTexture({ textureInfo: { pixelFormat: 'bgra', codedSize, handle: { ntHandle } }, allReferencesReleased: () => free(i) });
      await sharedTexture.sendSharedTexture({ frame: r.win.webContents.mainFrame, importedSharedTexture: t }, Number(a));
      some = true;
    } catch (e) { if (!t) free(i); if (!some) gone(e.message); } finally { t?.release(); }
  });
}
function listen(r) {
  const s = ctx.getSettings();
  r.audio?.stdin.end();
  const child = spawn(ctx.HELPER, ['audio', path.resolve(r.game.installDir), 'g' + (s.clipDiscord ? 'd' : '') + (s.clipMic ? 'm' : '')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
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
// The controller's Share button (Create on a DualSense): the helper prints a line for each press.
function shareButton(r) {
  r.share?.stdin.end();
  r.share = null;
  if (!ctx.getSettings().clipShare) return;
  const child = r.share = spawn(ctx.HELPER, ['share'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  child.on('error', (e) => console.error('[clip] share button', e.message));
  child.stdin.on('error', () => { /* already gone */ });
  child.stderr.on('data', (d) => console.error('[clip] share button', String(d).trim()));
  readline.createInterface({ input: child.stdout }).on('line', () => { if (r.share === child && rec === r) capture('clip'); });
}

// Saves the last seconds (or a screenshot) of the running game. Resolves true once the file is there.
async function capture(kind) {
  const r = rec, { t } = ctx, { folder, write } = ctx.media;
  if (!r?.live || asked) return false;
  tell(r, 'save', kind);
  let late;
  const data = await new Promise((resolve) => { asked = { kind, resolve }; late = setTimeout(() => done(null), 15000); });
  clearTimeout(late); // or it would cancel the next one
  let ok = false;
  try { if (data) { await write(folder(r.game.title), `${path.basename(folder(r.game.title))} ${stamp()}`, kind === 'shot' ? '.png' : '.mp4', data); ok = true; } } catch (e) { console.error('[clip] save', e); }
  console.log(`[clip] ${kind} ${ok ? 'saved' : 'not saved'}: ${r.game.title}`);
  ctx.notify(r.game, { kind: 'clip', label: t('Clip'), title: t(!ok ? 'Salvataggio non riuscito' : kind === 'shot' ? 'Screenshot salvato' : 'Clip salvata'), text: r.game.title, sound: ok ? kind : 'error' });
  return ok;
}
function done(data) { const a = asked; asked = null; a?.resolve(data); }

const HANDLERS = {
  'rec:state': (e, live) => { if (rec && e.sender === rec.win.webContents) { rec.live = !!live; if (!live && rec.video) { rec.video.stdin.end(); rec.video = null; } console.log(`[clip] ${live ? 'recording' : 'waiting for the window'}: ${rec.game.title}`); } },
  'rec:file': (e, data) => { if (rec && e.sender === rec.win.webContents) done(data ? Buffer.from(data) : null); },
  'clips:read': (_e, url) => { const p = ctx.media.own(url); if (!p) throw new Error('not a clip'); return fs.promises.readFile(p); },
  // The shorter copy goes next to the clip it was made from, which stays as it is.
  'clips:copy': (_e, url, data) => { const p = ctx.media.own(url); if (!p) throw new Error('not a clip'); return ctx.media.write(path.dirname(p), path.parse(p).name.replace(/ \(\d+\)$/, ''), '.mp4', Buffer.from(data)); },
  'clips:trash': async (_e, url) => { const p = ctx.media.own(url); if (!p) return false; await shell.trashItem(p); return true; }, // to the Recycle Bin
  'clips:folder': () => { const dir = ctx.media.root(); fs.mkdirSync(dir, { recursive: true }); return shell.openPath(dir); },
};

module.exports = {
  start(c) { ctx = c; for (const [k, fn] of Object.entries(HANDLERS)) ipcMain.handle(k, fn); },
  stop() { end(); for (const k of Object.keys(HANDLERS)) ipcMain.removeHandler(k); },
  settings(patch) {
    if (!rec) return;
    if ('clipKey' in patch) hotkey(rec);
    if ('clipShare' in patch) shareButton(rec);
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
  capture,
};
